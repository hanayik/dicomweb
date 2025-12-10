// dicomweb-store.ts - STOW-RS client for storing DICOM files via HTTP

import { readdir, stat } from 'fs/promises'
import { basename, extname, join, resolve } from 'path'

const BASE_URL = process.env.DICOMWEB_URL || 'http://localhost:3000/dicomweb'

interface StoreOptions {
    files: string[]
    studyUID?: string
}

function printUsage() {
    console.log('Usage: bun run dicomweb-store.ts <file1.dcm> [file2.dcm] [directory] ... [options]')
    console.log('')
    console.log('Options:')
    console.log('  --study=<studyUID>  - Store to specific study (validates StudyInstanceUID)')
    console.log('')
    console.log('Environment variables:')
    console.log('  DICOMWEB_URL - Base URL (default: http://localhost:3000/dicomweb)')
    console.log('')
    console.log('Examples:')
    console.log('  bun run dicomweb-store.ts ./image.dcm')
    console.log('  bun run dicomweb-store.ts ./dicom-folder/')
    console.log('  bun run dicomweb-store.ts ./image.dcm --study=1.2.3.4.5')
}

// Recursively collect DICOM files
async function collectDicomFiles(inputPaths: string[]): Promise<string[]> {
    const files: string[] = []

    for (const inputPath of inputPaths) {
        const resolvedPath = resolve(inputPath)

        try {
            const stats = await stat(resolvedPath)

            if (stats.isDirectory()) {
                const entries = await readdir(resolvedPath, { withFileTypes: true })
                const subPaths = entries.map((entry) => join(resolvedPath, entry.name))
                files.push(...(await collectDicomFiles(subPaths)))
            } else if (stats.isFile()) {
                const baseName = basename(resolvedPath)
                if (baseName.startsWith('.')) continue

                const ext = extname(resolvedPath).toLowerCase()
                if (ext === '.dcm' || ext === '' || ext === '.dicom') {
                    files.push(resolvedPath)
                }
            }
        } catch (error) {
            console.warn(`Warning: Cannot access ${resolvedPath}`)
        }
    }

    return files
}

function parseArgs(): StoreOptions | null {
    const args = process.argv.slice(2)

    if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
        printUsage()
        return null
    }

    const files: string[] = []
    let studyUID: string | undefined

    for (const arg of args) {
        if (arg.startsWith('--study=')) {
            studyUID = arg.slice(8)
        } else if (!arg.startsWith('--')) {
            files.push(arg)
        }
    }

    if (files.length === 0) {
        console.error('Error: No files specified')
        printUsage()
        return null
    }

    return { files, studyUID }
}

// Build multipart request body
async function buildMultipartBody(filePaths: string[]): Promise<{ body: Uint8Array; boundary: string }> {
    const boundary = `----DICOMwebBoundary${Date.now()}${Math.random().toString(36).slice(2)}`
    const encoder = new TextEncoder()
    const parts: Uint8Array[] = []

    for (const filePath of filePaths) {
        const fileData = await Bun.file(filePath).arrayBuffer()

        const header = [`--${boundary}`, 'Content-Type: application/dicom', '', ''].join('\r\n')

        parts.push(encoder.encode(header))
        parts.push(new Uint8Array(fileData))
        parts.push(encoder.encode('\r\n'))
    }

    parts.push(encoder.encode(`--${boundary}--\r\n`))

    // Concatenate
    const totalLength = parts.reduce((sum, part) => sum + part.length, 0)
    const body = new Uint8Array(totalLength)
    let offset = 0
    for (const part of parts) {
        body.set(part, offset)
        offset += part.length
    }

    return { body, boundary }
}

// Extract value from DICOM JSON element
function getValue(element: any): string {
    if (!element?.Value?.[0]) return '-'
    const val = element.Value[0]
    if (typeof val === 'object' && val.Alphabetic) return val.Alphabetic
    return String(val)
}

async function main() {
    const options = parseArgs()
    if (!options) {
        process.exit(1)
    }

    const files = await collectDicomFiles(options.files)

    if (files.length === 0) {
        console.error('No DICOM files found.')
        process.exit(1)
    }

    console.log(`Found ${files.length} DICOM file(s) to store.`)

    // Build URL
    let url = `${BASE_URL}/studies`
    if (options.studyUID) {
        url += `/${options.studyUID}`
        console.log(`Storing to study: ${options.studyUID}`)
    }

    console.log(`\nSending to: ${url}\n`)

    // Build multipart body
    const { body, boundary } = await buildMultipartBody(files)
    const contentType = `multipart/related; type="application/dicom"; boundary=${boundary}`

    try {
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': contentType,
                Accept: 'application/dicom+json'
            },
            body: body
        })

        const result = await response.json()

        if (response.status === 200) {
            console.log('All instances stored successfully!')
        } else if (response.status === 202) {
            console.log('Partial success - some instances failed.')
        } else if (response.status === 409) {
            console.log('All instances failed to store.')
        } else {
            console.log(`Unexpected status: ${response.status}`)
        }

        // Show results
        const successSeq = result['00081199']?.Value || []
        const failedSeq = result['00081198']?.Value || []

        if (successSeq.length > 0) {
            console.log(`\nSuccessfully stored: ${successSeq.length}`)
            for (const item of successSeq) {
                console.log(`  - ${getValue(item['00081155'])}`)
            }
        }

        if (failedSeq.length > 0) {
            console.log(`\nFailed to store: ${failedSeq.length}`)
            for (const item of failedSeq) {
                const sopUID = getValue(item['00081155'])
                const reason = getValue(item['00081197'])
                console.log(`  - ${sopUID} (reason: ${reason})`)
            }
        }

        const retrieveURL = getValue(result['00081190'])
        if (retrieveURL !== '-') {
            console.log(`\nRetrieve URL: ${retrieveURL}`)
        }

        process.exit(failedSeq.length > 0 ? 1 : 0)
    } catch (error) {
        console.error('Request failed:', error)
        process.exit(1)
    }
}

main()
