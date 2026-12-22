const db = require('@aws-sdk/client-dynamodb')
const s3 = require('@aws-sdk/client-s3')
const { SSMClient, GetParameterCommand } = require('@aws-sdk/client-ssm')
const { validFlatspaceDetails } = require('./validation.cjs')

// Flatspace rows contain only strings, numbers and the temporary deletion flag.
const value = v => typeof v === 'number' ? { N: String(v) } : typeof v === 'boolean' ? { BOOL: v } : { S: v }
const row = item => item && Object.fromEntries(Object.entries(item).map(([key, v]) =>
  [key, v.N !== undefined ? Number(v.N) : v.S ?? v.BOOL]))

exports.dependencies = () => {
  const { WORKSPACE: workspace, TABLE: TableName, BUCKET: Bucket } = process.env
  const dynamo = new db.DynamoDBClient({})
  const images = new s3.S3Client({})
  const parameters = new SSMClient({})
  const key = id => ({ TableName, Key: { id: value(id) } })
  const store = {
    async get(id) {
      return row((await dynamo.send(new db.GetItemCommand({ ...key(id), ConsistentRead: true }))).Item)
    },
    async list(status) {
      const rows = []
      let cursor
      do {
        const page = await dynamo.send(new db.ScanCommand({ TableName, ExclusiveStartKey: cursor,
          ConsistentRead: true, FilterExpression: '#s = :s', ExpressionAttributeNames: { '#s': 'status' },
          ExpressionAttributeValues: { ':s': value(status) } }))
        rows.push(...page.Items.map(row))
        cursor = page.LastEvaluatedKey
      } while (cursor)
      return rows
    },
    insert(entry) {
      return dynamo.send(new db.PutItemCommand({ TableName, ConditionExpression: 'attribute_not_exists(id)',
        Item: Object.fromEntries(Object.entries(entry).map(([k, v]) => [k, value(v)])) }))
    },
    async update(id, changes, expected) {
      const names = {}, values = {}, sets = [], removes = []
      for (const [k, v] of Object.entries(changes)) {
        names['#' + k] = k
        if (v === null) removes.push('#' + k)
        else {
          values[':' + k] = value(v)
          sets.push('#' + k + ' = :' + k)
        }
      }
      names['#status'] = 'status'
      names['#updatedAt'] = 'updatedAt'
      names['#imageKey'] = 'imageKey'
      values[':before'] = value(expected.status)
      values[':time'] = value(expected.updatedAt)
      values[':photo'] = value(expected.imageKey)
      const match = '#status = :before AND #updatedAt = :time AND #imageKey = :photo'
      const result = await dynamo.send(new db.UpdateItemCommand({ ...key(id), ReturnValues: 'ALL_NEW',
        ConditionExpression: changes.deleting ? match : 'attribute_not_exists(deleting) AND ' + match,
        UpdateExpression: 'SET ' + sets.join(', ') + (removes.length ? ' REMOVE ' + removes.join(', ') : ''),
        ExpressionAttributeNames: names, ExpressionAttributeValues: values }))
      return row(result.Attributes)
    },
    delete: id => dynamo.send(new db.DeleteItemCommand({ ...key(id), ConditionExpression: 'attribute_exists(deleting)' })),
    save: (Key, Body) => images.send(new s3.PutObjectCommand({ Bucket, Key, Body, ContentType: 'image/webp', IfNoneMatch: '*' })),
    remove: Key => images.send(new s3.DeleteObjectCommand({ Bucket, Key })),
    async photo(Key) {
      const response = await images.send(new s3.GetObjectCommand({ Bucket, Key }))
      return Buffer.from(await response.Body.transformToByteArray())
    },
  }
  const cache = new Map()
  async function secret(Name) {
    if (cache.get(Name)?.until > Date.now()) return cache.get(Name).text
    const response = await parameters.send(new GetParameterCommand({ Name, WithDecryption: true }))
    const text = response.Parameter.Value
    if (!text) throw Error('Configuration missing')
    cache.set(Name, { text, until: Date.now() + 60000 })
    return text
  }
  async function verify(token, local) {
    const name = local ? '/flat-girl/flatspace/beta/local-turnstile' : '/flat-girl/signup/turnstile-secret'
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(5000),
      body: JSON.stringify({ secret: await secret(name), response: token }),
    })
    if (!response.ok) throw Error('Verification unavailable')
    return response.json()
  }
  return { workspace, store, secret, verify, valid: validFlatspaceDetails }
}
