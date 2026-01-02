const esbuild = require("esbuild");
const fs = require("fs");
const path = require("path");

const isWatch = process.argv.includes("--watch");

// Ensure dist directory exists
if (!fs.existsSync("dist")) {
  fs.mkdirSync("dist");
}

// Copy static files
const publicDir = "public";
const distDir = "dist";

function copyPublicFiles() {
  const files = fs.readdirSync(publicDir);
  files.forEach((file) => {
    const srcPath = path.join(publicDir, file);
    const destPath = path.join(distDir, file);
    
    if (fs.statSync(srcPath).isDirectory()) {
      if (!fs.existsSync(destPath)) {
        fs.mkdirSync(destPath, { recursive: true });
      }
      const subFiles = fs.readdirSync(srcPath);
      subFiles.forEach((subFile) => {
        fs.copyFileSync(
          path.join(srcPath, subFile),
          path.join(destPath, subFile)
        );
      });
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  });
  console.log("✓ Copied public files");
}

copyPublicFiles();

// Build configuration
const buildOptions = {
  entryPoints: [
    "src/content.ts",
    "src/background.ts",
    "src/popup.ts",
  ],
  bundle: true,
  outdir: "dist",
  format: "iife",
  target: "chrome90",
  minify: !isWatch,
  sourcemap: isWatch,
};

async function build() {
  try {
    if (isWatch) {
      const ctx = await esbuild.context(buildOptions);
      await ctx.watch();
      console.log("👀 Watching for changes...");
      
      // Also watch public folder
      fs.watch(publicDir, { recursive: true }, () => {
        copyPublicFiles();
      });
    } else {
      await esbuild.build(buildOptions);
      console.log("✓ Build complete");
    }
  } catch (error) {
    console.error("Build failed:", error);
    process.exit(1);
  }
}

build();
