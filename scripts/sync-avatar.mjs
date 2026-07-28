import { copyFile, mkdir, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(
  root,
  "vendor/asahino-tera-vrm/public/models/asahino-tera.vrm",
);
const destination = resolve(root, "public/models/asahino-tera.vrm");

try {
  const sourceStat = await stat(source);
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(source, destination);
  console.log(
    `Synced Asahino Terra VRM (${sourceStat.size.toLocaleString()} bytes).`,
  );
} catch (error) {
  if (error?.code === "ENOENT") {
    console.error(
      "Asahino Terra VRM is missing. Run: git submodule update --init --recursive",
    );
    process.exitCode = 1;
  } else {
    throw error;
  }
}
