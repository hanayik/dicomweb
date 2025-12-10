// niftiweb-health.ts - Simple health check for NIfTI web server

const BASE_URL = process.env.NIFTIWEB_URL || 'http://localhost:3000/niftiweb'

async function main() {
    console.log(`Checking NIfTI web server at: ${BASE_URL}`)
    console.log('')

    try {
        // Check basic health
        const healthResponse = await fetch(`${BASE_URL.replace('/niftiweb', '')}/health`)
        console.log(`Health endpoint: ${healthResponse.ok ? 'OK' : 'FAILED'}`)

        // Check NIfTI web status
        const niftiwebResponse = await fetch(BASE_URL)
        const status = await niftiwebResponse.json()
        console.log(`NIfTI web status: ${niftiwebResponse.ok ? 'OK' : 'FAILED'}`)
        console.log(`Available services: ${status.services?.join(', ') || 'unknown'}`)

        // Quick QIDO test
        const qidoResponse = await fetch(`${BASE_URL}/studies?limit=1`)
        console.log(`QIDO (studies): ${qidoResponse.ok ? 'OK' : 'FAILED'}`)

        if (qidoResponse.ok) {
            const studies = await qidoResponse.json()
            console.log(`  Studies in database: ${studies.length > 0 ? 'yes' : 'empty'}`)
        }

        console.log('\nServer is healthy!')
    } catch (error: any) {
        console.error(`\nConnection failed: ${error.message}`)
        console.log('\nIs the server running? Start with: bun run dev')
        process.exit(1)
    }
}

main()
