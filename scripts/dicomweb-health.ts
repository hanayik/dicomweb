// dicomweb-health.ts - Simple health check for DICOMweb server

const BASE_URL = process.env.DICOMWEB_URL || 'http://localhost:3000/dicomweb'

async function main() {
    console.log(`Checking DICOMweb server at: ${BASE_URL}`)
    console.log('')

    try {
        // Check basic health
        const healthResponse = await fetch(`${BASE_URL.replace('/dicomweb', '')}/health`)
        console.log(`Health endpoint: ${healthResponse.ok ? 'OK' : 'FAILED'}`)

        // Check DICOMweb status
        const dicomwebResponse = await fetch(BASE_URL)
        const status = await dicomwebResponse.json()
        console.log(`DICOMweb status: ${dicomwebResponse.ok ? 'OK' : 'FAILED'}`)
        console.log(`Available services: ${status.services?.join(', ') || 'unknown'}`)

        // Quick QIDO test
        const qidoResponse = await fetch(`${BASE_URL}/studies?limit=1`, {
            headers: { Accept: 'application/dicom+json' }
        })
        console.log(`QIDO-RS (studies): ${qidoResponse.ok ? 'OK' : 'FAILED'}`)

        if (qidoResponse.ok) {
            const studies = await qidoResponse.json()
            console.log(`  Studies in database: ${studies.length > 0 ? 'yes' : 'empty'}`)
        }

        console.log('\nServer is healthy!')
    } catch (error: any) {
        console.error(`\nConnection failed: ${error.message}`)
        console.log('\nIs the server running? Start with: bun run src/index.ts')
        process.exit(1)
    }
}

main()
