import { build } from "esbuild";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

for (const browser of [true, false]) {
  const outfile = browser ? "../runtime/colyseus-sdk.js" : "vendor/colyseus.cjs";
  const result = await build({
    stdin: { contents: browser ? 'export { Client } from "colyseus.js"' :
      'Object.assign(exports, require("@colyseus/core"), require("@colyseus/schema"), require("@colyseus/ws-transport"))', resolveDir: process.cwd() },
    outfile, bundle: true, minify: true, metafile: true, legalComments: "inline",
    format: browser ? "esm" : "cjs", platform: browser ? "browser" : "node",
    target: browser ? "es2022" : "node18",
    external: browser ? [] : ["bufferutil", "utf-8-validate", "msgpackr-extract", "@pm2/io", "@colyseus/uwebsockets-transport"],
  });
  const packages = new Set();
  for (const file of Object.keys(result.metafile.inputs)) {
    const match = file.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)/);
    if (match) packages.add(match[1]);
  }
  const texts = [];
  for (const dir of [...packages].sort()) {
    const pkg = JSON.parse(await readFile(path.join(dir, "package.json")));
    const license = (await readdir(dir)).find(name => /^licen[cs]e(\.|$)/i.test(name));
    texts.push(pkg.name + " " + pkg.version + "\n" + (license ? await readFile(path.join(dir, license), "utf8") : pkg.license));
  }
  await writeFile(outfile + ".LICENSE.txt", texts.join("\n\n"));
}
