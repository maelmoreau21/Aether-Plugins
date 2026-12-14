#!/usr/bin/env node
// Build and sign an Aether extension package without compiling Aether Core.
//
//   node scripts/sign-package.cjs MANIFEST.json MODULE.wasm KEY.pk8 PUBLISHER_ID PUBLIC_KEY.txt OUTPUT.package.json \
//     [ML_DSA_KEY.pk8 ML_DSA_PUBLIC_KEY.txt]
//
// The two optional files add an ML-DSA-65 signature (hybrid package, Node 24.7+).
// Only Cores that understand hybrid packages can install them.
// KEY.pk8 is the binary PKCS#8 key written by `media-extension-pack keygen`. The
// package is verified against PUBLIC_KEY.txt before it is written, so a wrong
// signing secret fails here instead of at installation.
'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const c = require('./catalogue.cjs');

function sign({ manifest, wasm, privateKey, publisherId, mlDsaKey }) {
  const digest = c.sha256(wasm);
  const canonical = c.canonicalManifest(manifest);
  const bytes = c.signingBytes(canonical, publisherId, digest);
  const signature = crypto.sign(null, bytes, privateKey).toString('base64');
  const pkg = { manifest: canonical, publisherId, wasm: wasm.toString('base64'), sha256: digest, signature };
  if (mlDsaKey) pkg.mlDsaSignature = crypto.sign(null, bytes, mlDsaKey).toString('base64');
  return pkg;
}

function main() {
  const args = process.argv.slice(2);
  if (args.length !== 6 && args.length !== 8) {
    throw new Error('Usage: sign-package.cjs MANIFEST.json MODULE.wasm KEY.pk8 PUBLISHER_ID PUBLIC_KEY.txt OUTPUT.package.json [ML_DSA_KEY.pk8 ML_DSA_PUBLIC_KEY.txt]');
  }
  const [manifestFile, wasmFile, keyFile, publisherId, publicKeyFile, output, mlDsaKeyFile, mlDsaPublicKeyFile] = args;
  const privateKey = c.privateKeyObject(fs.readFileSync(keyFile));
  const publicKey = c.readPublicKey(publicKeyFile);
  if (c.rawPublicKey(privateKey) !== publicKey) {
    throw new Error(`The signing key does not match ${publicKeyFile}. Check the signing secret.`);
  }
  let mlDsaKey, mlDsaPublicKey;
  if (mlDsaKeyFile) {
    mlDsaKey = c.mlDsaPrivateKeyObject(fs.readFileSync(mlDsaKeyFile));
    mlDsaPublicKey = c.readPublicKey(mlDsaPublicKeyFile);
    if (c.rawMlDsaPublicKey(mlDsaKey) !== mlDsaPublicKey) {
      throw new Error(`The signing key does not match ${mlDsaPublicKeyFile}. Check the signing secret.`);
    }
  }
  const pkg = sign({
    manifest: JSON.parse(fs.readFileSync(manifestFile, 'utf8')),
    wasm: fs.readFileSync(wasmFile), privateKey, publisherId, mlDsaKey,
  });
  c.validatePackage(pkg, publicKey, { strictText: true, mlDsaPublicKey });
  const bytes = Buffer.from(JSON.stringify(pkg, null, 2));
  if (bytes.length > c.MAX_PACKAGE) throw new Error('Package exceeds the Core size limit');
  // Never overwrite: a published version is immutable.
  fs.writeFileSync(output, bytes, { flag: 'wx' });
  console.log(`${pkg.manifest.id}@${pkg.manifest.version} signed (${bytes.length} bytes, sha256 ${c.sha256(bytes)})`);
}

if (require.main === module) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { sign };
