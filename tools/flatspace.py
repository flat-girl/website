"""Package the Node Lambda or exercise the private moderator API."""
import argparse
import base64
import getpass
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import urllib.error
import urllib.request
import zipfile

from aws_common import AWS, bucket, project
from prepare_images import ROOT


def package():
    source = ROOT / 'cloud/aws'
    output = ROOT / '.deploy/flatspace'
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output) as temp:
        stage = Path(temp)
        for name in ('package.json', 'package-lock.json'):
            shutil.copyfile(source / name, stage / name)
        subprocess.run(['npm', 'ci', '--ignore-scripts', '--omit=dev', '--os=linux', '--cpu=arm64',
                        '--libc=glibc', '--no-audit', '--no-fund'], cwd=stage, check=True)
        for name in ('flatspace.cjs', 'flatspace-aws.cjs', 'admin-auth.cjs'):
            shutil.copyfile(source / 'lambda' / name, stage / name)
        # Compile the same field validator used by the storefront.
        subprocess.run(['node', '-e', """
const ts = require('typescript'), fs = require('node:fs')
const code = fs.readFileSync('../../web/shared/utils/flatspace.ts', 'utf8')
fs.writeFileSync(process.argv[1], ts.transpileModule(code, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true
} }).outputText)
""", str(stage / 'validation.cjs')], cwd=source, check=True)
        paths = list(stage.glob('*.cjs'))
        for name in ['sharp', 'emoji-regex', 'semver', 'detect-libc', '@img/colour',
                     '@img/sharp-linux-arm64', '@img/sharp-libvips-linux-arm64']:
            folder = stage / 'node_modules' / name
            if not (folder / 'package.json').is_file():
                raise ValueError(f'Missing ARM64 package {name}')
            paths.extend(p for p in folder.rglob('*') if p.is_file())
        archive = stage / 'function.zip'
        with zipfile.ZipFile(archive, 'w') as z:
            for path in sorted(paths):
                item = zipfile.ZipInfo(path.relative_to(stage).as_posix())
                item.external_attr = 0o100644 << 16
                z.writestr(item, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
        digest = hashlib.sha256(archive.read_bytes()).hexdigest()
        return archive.replace(output / (digest + '.zip'))


def publish_code(aws):
    path = package()
    key = 'flatspace/code/' + path.name
    aws.upload(bucket(aws.p, 'sources'), key, path, ContentType='application/zip',
               ChecksumSHA256=base64.b64encode(bytes.fromhex(path.stem)).decode())
    return key


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['package', 'local-turnstile', 'list', 'show', 'preview', 'edit', 'delete'])
    parser.add_argument('id', nargs='?')
    parser.add_argument('--workspace', choices=['beta', 'production'])
    parser.add_argument('--profile', default='flat-girl')
    parser.add_argument('--status', choices=['pending', 'accepted', 'declined'])
    parser.add_argument('--caption')
    parser.add_argument('--position', help='Nonnegative integer, or auto')
    parser.add_argument('--output', type=Path)
    parser.add_argument('--permanent', action='store_true')
    args = parser.parse_args()
    if args.action == 'package':
        print(package())
        return
    if args.action == 'local-turnstile':
        aws = AWS(args.profile, project())
        aws.writer()
        secret = getpass.getpass('Secret for the localhost Turnstile widget: ').strip()
        if not secret.startswith('0x') or len(secret) < 20 or secret != getpass.getpass('Repeat secret: ').strip():
            parser.error('Enter the same real widget secret twice')
        aws.call('ssm', 'put-parameter', Name='/flat-girl/flatspace/beta/local-turnstile',
                 Type='SecureString', Value=secret, Overwrite=True)
        print('Updated beta localhost verification. Restart the storefront after setting the public site key.')
        return
    if not args.workspace or (args.action != 'list' and not re.fullmatch('[a-f0-9-]{36}', args.id or '')):
        parser.error('Specify --workspace and a valid submission ID for single-post actions')
    if args.action == 'delete' and not args.permanent:
        parser.error('Use --permanent to confirm hard deletion')
    if args.action == 'preview' and not args.output:
        parser.error('Specify --output for the private image')
    aws = AWS(args.profile, project(), read_only=True)
    out = aws.outputs('flatspace-' + args.workspace)
    if out['Workspace'] != args.workspace or not re.fullmatch(r'https://[a-z0-9]+\.execute-api\.us-east-1\.amazonaws\.com', out['ApiOrigin']):
        raise ValueError('Unexpected Flatspace service')
    url = out['ApiOrigin'] + '/api/flatspace-admin/' + args.workspace + '/submissions'
    url += '?status=' + (args.status or 'pending') if args.action == 'list' else '/' + args.id
    if args.action == 'preview':
        url += '/preview'
    method = {'delete': 'DELETE', 'edit': 'PATCH'}.get(args.action, 'GET')
    fields = {key: value for key, value in vars(args).items() if key in ('caption', 'status') and value is not None}
    if args.position is not None:
        fields['position'] = None if args.position == 'auto' else int(args.position)
    username = input('Admin username: ')
    password = getpass.getpass('Admin password: ')
    token = base64.b64encode(f'{username}:{password}'.encode()).decode()
    headers = {'Authorization': 'Basic ' + token, 'Content-Type': 'application/json', 'Origin': 'https://admin.flatgirl.net'}
    request = urllib.request.Request(url, headers=headers, method=method,
                                     data=None if method == 'GET' else json.dumps(fields).encode())
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args):
            return None
    try:
        with urllib.request.build_opener(NoRedirect).open(request, timeout=25) as response:
            if args.action == 'preview':
                with args.output.open('xb') as stream:
                    args.output.chmod(0o600)
                    stream.write(response.read())
            else:
                print(json.dumps(json.load(response), ensure_ascii=False, indent=2))
    except urllib.error.HTTPError as error:
        raise SystemExit(f'Moderation request failed (HTTP {error.code})') from None


if __name__ == '__main__':
    main()
