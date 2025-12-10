import pkg from './package.json'

const result = await Bun.build({
    entrypoints: ['./src/index.ts'],
    outdir: './dist',
    target: 'bun',
    minify: true,
    sourcemap: 'linked',
    define: {
        BUILD_VERSION: JSON.stringify(pkg.version)
    },
    compile: {
        outfile: 'dicomweb-server',
        autoloadDotenv: false, // Disable .env loading
        autoloadBunfig: false // Disable bunfig.toml loading
    }
})

if (!result.success) {
    console.error('Build failed:')
    for (const log of result.logs) {
        console.error(log)
    }
    process.exit(1)
}

console.log(`Built dicomweb-server v${pkg.version}`)
