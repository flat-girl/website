import { CfnParameter, Duration, RemovalPolicy, Tags } from 'aws-cdk-lib'
import * as iam from 'aws-cdk-lib/aws-iam'
import * as s3 from 'aws-cdk-lib/aws-s3'
import * as db from 'aws-cdk-lib/aws-dynamodb'
import * as lambda from 'aws-cdk-lib/aws-lambda'
import * as logs from 'aws-cdk-lib/aws-logs'
import * as api from 'aws-cdk-lib/aws-apigatewayv2'
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations'
import type { Construct } from 'constructs'
import { Base } from './stacks.js'
import { bucketName, roleArn, stacks, type Config } from './config.js'

type Workspace = 'beta' | 'production'
const name = (env: Workspace) => 'flat-girl-' + env + '-flatspace'
const stackName = (env: Workspace) => stacks[env === 'beta' ? 'flatspace-beta' : 'flatspace-production']

// Separate access template keeps the existing access stack within its inline size limit.
// Only an administrator can provision these roles. The application stacks import them.
export class FlatspaceAccess extends Base {
  constructor(scope: Construct, p: Config) {
    super(scope, stacks['flatspace-access'], p, true)
    const arn = (service: string, resource: string) => `arn:aws:${service}:${p.region}:${p.account}:${resource}`
    const operator = new iam.ManagedPolicy(this, 'Operator', {
      roles: [iam.Role.fromRoleName(this, 'ProjectOperator', 'flat-girl-operator')],
    })
    const execution = new iam.ManagedPolicy(this, 'Execution', {
      roles: [iam.Role.fromRoleName(this, 'ProjectExecution', 'flat-girl-cloudformation')],
    })
    const allow = (actions: string[], resources: string[]) => new iam.PolicyStatement({ actions, resources })
    operator.addStatements(allow(['s3:PutObject', 's3:GetObject'], ['arn:aws:s3:::' + bucketName(p, 'sources') + '/flatspace/code/*']))
    for (const env of ['beta', 'production'] as const) {
      const bucket = 'arn:aws:s3:::' + bucketName(p, 'flatspace-' + env)
      const table = arn('dynamodb', 'table/' + name(env))
      const fn = arn('lambda', 'function:' + name(env))
      const group = arn('logs', 'log-group:/aws/lambda/' + name(env))
      const role = new iam.Role(this, env + 'Service', { roleName: name(env), assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com') })
      const parameters = ['/flat-girl/admin/authorization-sha256', '/flat-girl/signup/turnstile-secret',
        '/flat-girl/flatspace/' + env + '/origin']
      if (env === 'beta') parameters.push('/flat-girl/beta/authorization-sha256', '/flat-girl/flatspace/beta/local-turnstile')
      role.addToPolicy(allow(['ssm:GetParameter'], parameters.map(path => arn('ssm', 'parameter' + path))))
      role.addToPolicy(allow(['logs:CreateLogStream', 'logs:PutLogEvents'], [group + ':*']))
      role.addToPolicy(allow(['s3:GetObject', 's3:PutObject', 's3:DeleteObject'], [bucket + '/photos/*']))
      role.addToPolicy(allow(['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem', 'dynamodb:Scan'], [table]))
      operator.addStatements(allow(['cloudformation:*'], [arn('cloudformation', 'stack/' + stackName(env) + '/*')]),
        allow(['ssm:PutParameter'], parameters.filter(path => path.startsWith('/flat-girl/flatspace/')).map(path => arn('ssm', 'parameter' + path))))
      execution.addStatements(new iam.PolicyStatement({ actions: ['iam:PassRole'], resources: [role.roleArn],
        conditions: { StringEquals: { 'iam:PassedToService': 'lambda.amazonaws.com' } } }),
        allow(['s3:CreateBucket', 's3:GetBucket*', 's3:ListBucket', 's3:GetEncryptionConfiguration',
          's3:PutEncryptionConfiguration', 's3:PutBucketPolicy', 's3:DeleteBucketPolicy', 's3:PutBucketTagging',
          's3:PutBucketPublicAccessBlock', 's3:PutBucketOwnershipControls', 's3:TagResource', 's3:UntagResource'], [bucket]),
        allow(['dynamodb:CreateTable', 'dynamodb:Describe*', 'dynamodb:UpdateTable', 'dynamodb:TagResource', 'dynamodb:UntagResource', 'dynamodb:ListTagsOfResource'], [table]),
        allow(['lambda:CreateFunction', 'lambda:DeleteFunction', 'lambda:GetFunction*', 'lambda:UpdateFunction*', 'lambda:ListTags',
          'lambda:TagResource', 'lambda:UntagResource', 'lambda:AddPermission', 'lambda:RemovePermission', 'lambda:GetPolicy'], [fn, fn + ':*']),
        allow(['logs:CreateLogGroup', 'logs:DeleteLogGroup', 'logs:PutRetentionPolicy', 'logs:DeleteRetentionPolicy', 'logs:TagResource',
          'logs:UntagResource', 'logs:ListTagsForResource', 'logs:TagLogGroup', 'logs:UntagLogGroup', 'logs:ListTagsLogGroup'], [group, group + ':*']))
    }
  }
}

export class Flatspace extends Base {
  constructor(scope: Construct, p: Config, env: Workspace) {
    super(scope, stackName(env), p)
    Tags.of(this).add('Environment', env)
    // A dedicated unversioned bucket lets hard delete remove the only stored copy.
    const photos = new s3.Bucket(this, 'Photos', { bucketName: bucketName(p, 'flatspace-' + env),
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL, objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      encryption: s3.BucketEncryption.S3_MANAGED, enforceSSL: true, removalPolicy: RemovalPolicy.RETAIN })
    const posts = new db.Table(this, 'Posts', { tableName: name(env), partitionKey: { name: 'id', type: db.AttributeType.STRING },
      billingMode: db.BillingMode.PAY_PER_REQUEST, removalPolicy: RemovalPolicy.RETAIN })
    const codeKey = new CfnParameter(this, 'CodeKey', { type: 'String', allowedPattern: 'flatspace/code/[a-f0-9]{64}[.]zip' })
    const fn = new lambda.Function(this, 'Service', { functionName: name(env), runtime: lambda.Runtime.NODEJS_24_X,
      architecture: lambda.Architecture.ARM_64, handler: 'flatspace.handler', memorySize: 512, timeout: Duration.seconds(20),
      logGroup: new logs.LogGroup(this, 'Logs', { logGroupName: '/aws/lambda/' + name(env), retention: logs.RetentionDays.ONE_MONTH }),
      role: iam.Role.fromRoleArn(this, 'Runtime', roleArn(p, env + '-flatspace'), { mutable: false }),
      code: lambda.Code.fromBucket(s3.Bucket.fromBucketName(this, 'Packages', bucketName(p, 'sources')), codeKey.valueAsString),
      environment: { WORKSPACE: env, TABLE: posts.tableName, BUCKET: photos.bucketName } })
    const gateway = new api.HttpApi(this, 'Api', { apiName: name(env), createDefaultStage: false })
    const integration = new HttpLambdaIntegration('Handler', fn)
    const admin = '/api/flatspace-admin/' + env + '/submissions'
    const { GET, POST, PATCH, DELETE } = api.HttpMethod
    for (const [path, methods] of [
      ['/api/flatspace/posts', [GET]], ['/api/flatspace/images/{id}', [GET]], ['/api/flatspace/submissions', [POST]],
      [admin, [GET]], [admin + '/{id}', [GET, PATCH, DELETE]], [admin + '/{id}/preview', [GET]],
    ] as [string, api.HttpMethod[]][]) gateway.addRoutes({ path, methods, integration })
    new api.HttpStage(this, 'Stage', { httpApi: gateway, stageName: '$default', autoDeploy: true, throttle: { rateLimit: 10, burstLimit: 30 } })
    this.output('Workspace', env)
    this.output('ApiOrigin', gateway.apiEndpoint)
    this.output('BucketName', photos.bucketName)
    this.output('TableName', posts.tableName)
    this.output('CodePackage', codeKey.valueAsString)
  }
}
