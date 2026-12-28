#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
version=$(tr -d '\r\n' < VERSION)
[[ $version =~ ^[0-9]{2}\.[0-9]{2}\.[0-9]{2}\.[1-9][0-9]{0,2}$ ]]
[[ $(tar -xOzf "$1/server.tar.gz" VERSION) == "$version" ]]
keys=${LUNADECK_KEYS:-$HOME/.config/lunadeck/private}
bin=${ANDROID_BUILD_TOOLS:?Set ANDROID_BUILD_TOOLS to the Android SDK build-tools directory}
runtime=$(awk -F"'" '/WEB_RUNTIME/ {print $6}' android/app/build.gradle)
[[ $runtime =~ ^[1-9][0-9]*$ ]]
cd "$1"
apk="Lunadeck-$version.apk"
"$bin/aapt2" dump badging android-unsigned.apk > badging.txt
grep -Fq "versionName='$version'" badging.txt
if grep '^uses-permission:' badging.txt | grep -Fv -e "'android.permission.INTERNET'" -e "'android.permission.CAMERA'" -e "'org.lunadeck.mobile.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'";then
  echo 'Unexpected permissions in build' >&2
  exit 1
fi
python3 - "$keys/hotupdate.pub" <<'PY'
import sys,zipfile,pathlib,tarfile
key=pathlib.Path(sys.argv[1]).read_bytes().strip()
with zipfile.ZipFile('android-unsigned.apk') as apk, zipfile.ZipFile('web.zip') as web, tarfile.open('server.tar.gz') as server:
    if not key or not any(key in apk.read(n) for n in apk.namelist() if n.endswith('.dex')):
        raise SystemExit('Missing verification key in APK')
    for item in web.infolist():
        if not item.is_dir():
            name=item.filename
            if web.read(name)!=apk.read('assets/public/'+name) or web.read(name)!=server.extractfile('web/'+name).read():
                raise SystemExit('Inconsistent application assets')
PY
"$bin/zipalign" -c -P 16 4 android-unsigned.apk
"$bin/apksigner" sign --ks "$keys/android.p12" --ks-key-alias release \
  --ks-pass "file:$keys/keystore-pass" \
  --v4-signing-enabled false --out "$apk" android-unsigned.apk
"$bin/apksigner" verify --verbose "$apk"
node --input-type=module - "$keys" "$version" "$runtime" <<'JS'
import {createHash,createPublicKey,sign,verify} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
const [root,version,abi]=process.argv.slice(2)
const bundle=readFileSync('web.zip')
const size=bundle.length
const runtime=Number(abi)
const sha256=createHash('sha256').update(bundle).digest('hex')
const message=Buffer.from(['Lunadeck',version,runtime,size,sha256].join('|'))
const signature=sign('sha256',message,readFileSync(root+'/hotupdate.pem'))
const key=createPublicKey({key:Buffer.from(readFileSync(root+'/hotupdate.pub','utf8'),'base64'),format:'der',type:'spki'})
if(!verify('sha256',message,key,signature))throw Error('Unexpected verification key')
writeFileSync('update.json',JSON.stringify({version,runtime,size,sha256,signature:signature.toString('base64')})+'\n')
JS
sha256sum "$apk" server.tar.gz web.zip update.json > SHA256SUMS
sha256sum -c SHA256SUMS
