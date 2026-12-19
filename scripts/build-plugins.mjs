// Builds the Lume runtime and LibreOffice plugin packages and the signed plugin index.
// Usage:
//   node scripts/build-plugins.mjs --key <ed25519-private.pem> --out <dir> --base-url <url> [--only runtime|office]
// Rootfs tarballs default to ../.tools/stage4 (override with LUME_ROOTFS_ARM64 /
// LUME_ROOTFS_X86_64) and Office overlays to ../.tools/stage5 (override with
// LUME_OFFICE_ROOTFS_ARM64 / LUME_OFFICE_ROOTFS_X86_64). The Ed25519 public
// key embedded in LumeExtensionsPlugin must match the private key used here.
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
const stage5 = path.resolve(repo, "..", ".tools", "stage5");
const keyPath = path.resolve(repo, args.get("key") || path.join(stage4, "keys", "plugin-ed25519-private.pem"));
const outDir = path.resolve(repo, args.get("out") || path.join(stage4, "dist"));
const baseUrl = (args.get("base-url") || "http://127.0.0.1:8766/").replace(/\/+$/, "") + "/";
const runtimeVersion = args.get("version") || "1.0.0";
const officeVersion = args.get("office-version") || "1.0.0";
const only = args.get("only") || "all";

const rootfsByAbi = {
  arm64: process.env.LUME_ROOTFS_ARM64 || path.join(stage4, "ubuntu-base-24.04.5-base-arm64.tar.gz"),
  x86_64: process.env.LUME_ROOTFS_X86_64 || path.join(stage4, "ubuntu-base-24.04.5-base-amd64.tar.gz"),
};
const installedSizeByAbi = {
  arm64: 108_000_000,
  x86_64: 85_000_000,
};
const officeRootfsByAbi = {
  arm64: process.env.LUME_OFFICE_ROOTFS_ARM64 || path.join(stage5, "office-rootfs-arm64.tar.gz"),
  x86_64: process.env.LUME_OFFICE_ROOTFS_X86_64 || path.join(stage5, "office-rootfs-amd64.tar.gz"),
};
const officeInstalledSizeByAbi = {
  arm64: 720_000_000,
  x86_64: 690_000_000,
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

async function buildPackage(spec) {
  const {
    pluginId, name, type, abi, pluginVersion, rootfsPath, description,
    changelog, entryDescription, dependencies, permissions, installedSize,
  } = spec;
  const pluginJson = JSON.stringify(
    {
      id: pluginId,
      name,
      version: pluginVersion,
      abi,
      type,
      description,
      entry: "rootfs",
      dependencies,
      permissions,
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

  console.log(`built ${fileName} (${(zipBuffer.length / 1048576).toFixed(1)} MB)`);
  return {
    id: pluginId,
    name,
    version: pluginVersion,
    type,
    abi,
    description,
    changelog,
    size: zipBuffer.length,
    installedSize,
    sha256: sha256Hex(zipBuffer),
    signature,
    downloadUrl: baseUrl + fileName,
    mirrors: [],
    minAppVersion: "1.0.0",
    dependencies,
    permissions,
    entryDescription,
  };
}

const plugins = [];
if (only === "all" || only === "runtime") {
  for (const abi of ["arm64", "x86_64"]) {
    const rootfs = rootfsByAbi[abi];
    if (!rootfs || !statSync(rootfs).isFile()) throw new Error(`missing rootfs tarball for ${abi}: ${rootfs}`);
    plugins.push(
      await buildPackage({
        pluginId: "lume.runtime.linux",
        name: "虚拟运行环境",
        type: "runtime",
        abi,
        pluginVersion: runtimeVersion,
        rootfsPath: rootfs,
        description: "PRoot + Ubuntu 24.04.5 LTS 最小运行环境",
        changelog: ["首个版本：PRoot + Ubuntu 24.04.5 LTS 最小运行环境（不含 LibreOffice）。"],
        entryDescription: "PRoot + Ubuntu 24.04.5 LTS 最小运行环境，为办公文档转换等后续插件提供受控 Linux 运行时。",
        dependencies: [],
        permissions: ["runtime.rootfs"],
        installedSize: installedSizeByAbi[abi] || 100_000_000,
      }),
    );
  }
}
if (only === "all" || only === "office") {
  for (const abi of ["arm64", "x86_64"]) {
    const rootfs = officeRootfsByAbi[abi];
    if (!rootfs || !statSync(rootfs).isFile()) throw new Error(`missing office overlay tarball for ${abi}: ${rootfs}`);
    plugins.push(
      await buildPackage({
        pluginId: "lume.office.libreoffice",
        name: "LibreOffice / 办公文件能力",
        type: "office",
        abi,
          pluginVersion: officeVersion,
        rootfsPath: rootfs,
        description: "LibreOffice headless 办公文档能力（Writer/Calc/Impress）",
          changelog:
            officeVersion === "1.0.0"
              ? ["首个版本：LibreOffice headless 文档读写与格式转换，依赖虚拟运行环境。"]
              : [
                  "新增 LibreOffice UNO 富文档合成能力：公式、彩色文字/高亮、粗斜体/下划线/上下标、表格、图片、页眉页脚页码、目录与分页。",
                ],
        entryDescription: "使用 LibreOffice headless 进行复杂 Office 文档的读取与格式转换，不重复内置 Ubuntu 基础系统。",
        dependencies: [`lume.runtime.linux>=${runtimeVersion}`],
        permissions: ["runtime.execute"],
        installedSize: officeInstalledSizeByAbi[abi] || 610_000_000,
      }),
    );
  }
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
