// Builds the Lume runtime plugin packages and the signed plugin index.
// Usage:
//   node scripts/build-plugins.mjs --key <ed25519-private.pem> --out <dir> --base-url <url>
// Rootfs tarballs default to ../.tools/stage4 (override with LUME_ROOTFS_ARM64 /
// LUME_ROOTFS_X86_64). The Ed25519 public key embedded in LumeExtensionsPlugin
// must match the private key used here.
import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import JSZip from "jszip";

const args = new Map();
for (let i = 2; i < process.argv.length; i++) {
  const arg = process.argv[i];
  if (!arg.startsWith("--")) continue;
  const next = process.argv[i + 1];
  if (!next || next.startsWith("--")) args.set(arg.slice(2), "true");
  else {
    args.set(arg.slice(2), next);
    i++;
  }
}

const repo = path.resolve(process.cwd());
const stage4 = path.resolve(repo, "..", ".tools", "stage4");
const keyPath = path.resolve(repo, args.get("key") || path.join(stage4, "keys", "plugin-ed25519-private.pem"));
const outDir = path.resolve(repo, args.get("out") || path.join(stage4, "dist"));
const baseUrl = (args.get("base-url") || "http://127.0.0.1:8766/").replace(/\/+$/, "") + "/";
const version = args.get("version") || "1.0.0";

const rootfsByAbi = {
  arm64: process.env.LUME_ROOTFS_ARM64 || path.join(stage4, "ubuntu-base-24.04.5-base-arm64.tar.gz"),
  x86_64: process.env.LUME_ROOTFS_X86_64 || path.join(stage4, "ubuntu-base-24.04.5-base-amd64.tar.gz"),
};
const installedSizeByAbi = {
  arm64: 108_000_000,
  x86_64: 85_000_000,
};

const privateKey = createPrivateKey(readFileSync(keyPath, "utf8"));
const publicKey = createPublicKey(privateKey);
const publicRaw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
const expectedPublic = "Kq5liwoM/Z050Tyt7hVmzWpXkO/oQ5k2ynjThV+Bp/4=";
if (publicRaw.toString("base64") !== expectedPublic) {
  throw new Error(
    `Ed25519 public key mismatch: ${publicRaw.toString("base64")} != embedded ${expectedPublic}`,
  );
}

mkdirSync(outDir, { recursive: true });

function sha256Hex(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

async function buildPackage(abi, rootfsPath) {
  const jniDir = path.join(repo, "android", "app", "src", "main", "jniLibs", abi);
  const binaries = ["libproot.so", "libproot_loader.so", "libtalloc.so", "libandroid-shmem.so"];
  const pluginId = "lume.runtime.linux";
  const pluginVersion = version;
  const pluginJson = JSON.stringify(
    {
      id: pluginId,
      name: "虚拟运行环境",
      version: pluginVersion,
      abi,
      type: "runtime",
      description: "PRoot + Ubuntu 24.04.5 LTS 最小运行环境",
      entry: "rootfs",
    },
    null,
    2,
  );

  const zip = new JSZip();
  zip.file("plugin.json", pluginJson);
  zip.file("rootfs.tar.gz", readFileSync(rootfsPath), { binary: true, compression: "STORE" });
  const zipBuffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "STORE",
    platform: "UNIX",
  });
  const digest = createHash("sha256").update(zipBuffer).digest();
  const signature = sign(null, digest, privateKey).toString("base64");
  const fileName = `${pluginId}-${pluginVersion}-${abi}.zip`;
  writeFileSync(path.join(outDir, fileName), zipBuffer);

  console.log(
    `built ${fileName} (${(zipBuffer.length / 1048576).toFixed(1)} MB, binaries: ${binaries.join(", ")})`,
  );
  return {
    id: pluginId,
    name: "虚拟运行环境",
    version: pluginVersion,
    type: "runtime",
    abi,
    description: "PRoot + Ubuntu 24.04.5 LTS 最小运行环境，为办公文档转换等后续插件提供受控 Linux 运行时。",
    changelog: ["首个版本：PRoot + Ubuntu 24.04.5 LTS 最小运行环境（不含 LibreOffice）。"],
    size: zipBuffer.length,
    installedSize: installedSizeByAbi[abi] || 100_000_000,
    sha256: sha256Hex(zipBuffer),
    signature,
    downloadUrl: baseUrl + fileName,
    mirrors: [],
    minAppVersion: "1.0.0",
    dependencies: [],
    permissions: ["runtime.rootfs"],
  };
}

const plugins = [];
for (const abi of ["arm64", "x86_64"]) {
  const rootfs = rootfsByAbi[abi];
  if (!rootfs || !statSync(rootfs).isFile()) throw new Error(`missing rootfs tarball for ${abi}: ${rootfs}`);
  plugins.push(await buildPackage(abi, rootfs));
}

const payload = {
  version: 1,
  generatedAt: new Date().toISOString(),
  plugins,
};
const payloadBytes = Buffer.from(JSON.stringify(payload, null, 2), "utf8");
const indexSignature = sign(null, payloadBytes, privateKey);
const wrapper = {
  payload: payloadBytes.toString("base64"),
  signature: indexSignature.toString("base64"),
};
writeFileSync(path.join(outDir, "index.json"), JSON.stringify(wrapper, null, 2));
console.log(`index: ${path.join(outDir, "index.json")} (${plugins.length} entries, signed with ${publicRaw.toString("base64")})`);
