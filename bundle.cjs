const fs = require("node:fs");
const code = require("esbuild").buildSync({
  entryPoints: ["pov-worker.js"],
  bundle: true,
  minify: true,
  charset: "utf8",
  platform: "browser",
  write: false,
}).outputFiles[0].contents;
const licenses = ["hyparquet", "fzstd"]
  .map(
    (name) =>
      name +
      "\n" +
      fs.readFileSync("node_modules/" + name + "/LICENSE", "utf8"),
  )
  .join("\n");
fs.writeFileSync(
  "pov-worker.bundle.js",
  "/*\n" + licenses + "\n*/\n" + Buffer.from(code).toString().trimEnd() + "\n",
);
