// store-scu.ts - Send DICOM files to a server
const dcmjsDimse = require('dcmjs-dimse')
const { Client, Transcoding } = dcmjsDimse
const { CStoreRequest } = dcmjsDimse.requests
const { Status, TransferSyntax } = dcmjsDimse.constants
const path = require('path')
const fs = require('fs')

const HOST = process.env.HOST || 'localhost'
const PORT = Number(process.env.PORT) || 11112
const CALLED_AET = process.env.CALLED_AET || 'DICOM_SCP'
const CALLING_AET = process.env.CALLING_AET || 'STORE_SCU'

// Get file paths from command line arguments
const filePaths = process.argv.slice(2)

if (filePaths.length === 0) {
    console.log('Usage: bun run store-scu.ts <file1.dcm> [file2.dcm] [directory] ...')
    console.log('')
    console.log('Environment variables:')
    console.log('  HOST        - Server hostname (default: localhost)')
    console.log('  PORT        - Server port (default: 11112)')
    console.log('  CALLED_AET  - Called AE Title (default: DICOM_SCP)')
    console.log('  CALLING_AET - Calling AE Title (default: STORE_SCU)')
    console.log('')
    console.log('Examples:')
    console.log('  bun run store-scu.ts ./image.dcm')
    console.log('  bun run store-scu.ts ./dicom-folder/')
    console.log('  PORT=4242 bun run store-scu.ts ./image.dcm')
    process.exit(1)
}

// Recursively collect all DICOM files
function collectDicomFiles(inputPaths: string[]): string[] {
    const files: string[] = []

    for (const inputPath of inputPaths) {
        const resolvedPath = path.resolve(inputPath)

        if (!fs.existsSync(resolvedPath)) {
            console.warn(`Warning: Path not found: ${resolvedPath}`)
            continue
        }

        const stat = fs.statSync(resolvedPath)

        if (stat.isDirectory()) {
            // Recursively scan directory
            const entries = fs.readdirSync(resolvedPath, { withFileTypes: true })
            const subPaths = entries.map((entry: any) => path.join(resolvedPath, entry.name))
            files.push(...collectDicomFiles(subPaths))
        } else if (stat.isFile()) {
            // Skip hidden files (like .DS_Store)
            const baseName = path.basename(resolvedPath)
            if (baseName.startsWith('.')) {
                continue
            }

            // Check if it looks like a DICOM file (by extension or no extension)
            const ext = path.extname(resolvedPath).toLowerCase()
            if (ext === '.dcm' || ext === '' || ext === '.dicom') {
                files.push(resolvedPath)
            }
        }
    }

    return files
}

async function main() {
    // Initialize transcoding for compressed files
    console.log('Initializing transcoding...')
    await Transcoding.initializeAsync()

    const files = collectDicomFiles(filePaths)

    if (files.length === 0) {
        console.error('No DICOM files found.')
        process.exit(1)
    }

    console.log(`Found ${files.length} DICOM file(s) to send.`)
    console.log(`Sending to ${HOST}:${PORT} (AET: ${CALLED_AET})...\n`)

    const client = new Client()

    let successCount = 0
    let failCount = 0

    // Add a C-STORE request for each file
    for (const filePath of files) {
        const request = new CStoreRequest(filePath)

        // Allow additional transfer syntaxes for compressed files
        request.setAdditionalTransferSyntaxes([
            TransferSyntax.Jpeg2000Lossless,
            TransferSyntax.Jpeg2000Lossy,
            TransferSyntax.JpegLossless,
            TransferSyntax.JpegBaseline,
            TransferSyntax.JpegLsLossless,
            TransferSyntax.JpegLsLossy,
            TransferSyntax.RleLossless
        ])

        request.on('response', (response: any) => {
            const status = response.getStatus()
            const fileName = path.basename(filePath)

            if (status === Status.Success) {
                console.log(`✓ ${fileName}`)
                successCount++
            } else {
                console.log(`✗ ${fileName} - Status: ${status}`)
                failCount++
            }
        })

        client.addRequest(request)
    }

    // Handle events
    client.on('networkError', (e: Error) => {
        console.error('Network error:', e.message)
        process.exit(1)
    })

    client.on('associationRejected', (result: any) => {
        console.error('Association rejected:', result)
        process.exit(1)
    })

    client.on('closed', () => {
        console.log(`\nComplete: ${successCount} succeeded, ${failCount} failed.`)
        process.exit(failCount > 0 ? 1 : 0)
    })

    // Send all requests
    client.send(HOST, PORT, CALLING_AET, CALLED_AET)
}

main().catch((err) => {
    console.error('Error:', err)
    process.exit(1)
})
