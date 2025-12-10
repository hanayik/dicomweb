// dicomweb-retrieve.ts - WADO-RS client for retrieving DICOM instances

import { mkdir } from 'fs/promises'
import { join } from 'path'

const BASE_URL = process.env.DICOMWEB_URL || 'http://localhost:3000/dicomweb'
const OUTPUT_DIR = process.env.OUTPUT_DIR || './retrieved'

type RetrieveLevel = 'study' | 'series' | 'instance'
type OutputFormat = 'dicom' | 'metadata' | 'rendered'

interface RetrieveOptions {
    level: RetrieveLevel
    studyUID: string
    seriesUID?: string
    instanceUID?: string
    format: OutputFormat
    imageFormat?: 'jpeg' | 'png'
}

function printUsage() {
    console.log('Usage: bun run dicomweb-retrieve.ts <level> <UIDs...> [options]')
    console.log('')
    console.log('Levels:')
    console.log('  study <studyUID>                    - Retrieve entire study')
    console.log('  series <studyUID> <seriesUID>       - Retrieve entire series')
    console.log('  instance <studyUID> <seriesUID> <sopUID> - Retrieve single instance')
    console.log('')
    console.log('Options:')
    console.log('  --format=dicom      - Download as DICOM files (default)')
    console.log('  --format=metadata   - Get metadata as JSON')
    console.log('  --format=rendered   - Get rendered image (instance only)')
    console.log('  --image=jpeg        - Image format for rendered (default: jpeg)')
    console.log('  --image=png         - Image format for rendered')
    console.log('')
    console.log('Environment variables:')
    console.log('  DICOMWEB_URL - Base URL (default: http://localhost:3000/dicomweb)')
    console.log('  OUTPUT_DIR   - Output directory (default: ./retrieved)')
    console.log('')
    console.log('Examples:')
    console.log('  bun run dicomweb-retrieve.ts study 1.2.3.4.5')
    console.log('  bun run dicomweb-retrieve.ts series 1.2.3.4.5 1.2.3.4.6')
    console.log('  bun run dicomweb-retrieve.ts instance 1.2.3 1.2.4 1.2.5 --format=rendered')
    console.log('  bun run dicomweb-retrieve.ts instance 1.2.3 1.2.4 1.2.5 --format=metadata')
}

function parseArgs(): RetrieveOptions | null {
    const args = process.argv.slice(2)

    if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
        printUsage()
        return null
    }

    const level = args[0] as RetrieveLevel

    if (!['study', 'series', 'instance'].includes(level)) {
        console.error(`Invalid level: ${level}`)
        printUsage()
        return null
    }

    let studyUID: string
    let seriesUID: string | undefined
    let instanceUID: string | undefined
    let format: OutputFormat = 'dicom'
    let imageFormat: 'jpeg' | 'png' = 'jpeg'

    // Parse positional args based on level
    if (level === 'study') {
        if (args.length < 2 || args[1].startsWith('--')) {
            console.error('Error: study level requires studyUID')
            return null
        }
        studyUID = args[1]
    } else if (level === 'series') {
        if (args.length < 3 || args[1].startsWith('--') || args[2].startsWith('--')) {
            console.error('Error: series level requires studyUID and seriesUID')
            return null
        }
        studyUID = args[1]
        seriesUID = args[2]
    } else {
        if (args.length < 4 || args[1].startsWith('--') || args[2].startsWith('--') || args[3].startsWith('--')) {
            console.error('Error: instance level requires studyUID, seriesUID, and sopUID')
            return null
        }
        studyUID = args[1]
        seriesUID = args[2]
        instanceUID = args[3]
    }

    // Parse options
    for (const arg of args) {
        if (arg.startsWith('--format=')) {
            format = arg.slice(9) as OutputFormat
        } else if (arg.startsWith('--image=')) {
            imageFormat = arg.slice(8) as 'jpeg' | 'png'
        }
    }

    return { level, studyUID, seriesUID, instanceUID, format, imageFormat }
}

// Parse multipart response to extract DICOM parts
async function parseMultipartResponse(response: Response): Promise<ArrayBuffer[]> {
    const contentType = response.headers.get('Content-Type') || ''
    const boundaryMatch = contentType.match(/boundary=([^;]+)/)

    if (!boundaryMatch) {
        // Single part response
        return [await response.arrayBuffer()]
    }

    const boundary = boundaryMatch[1].replace(/^["']|["']$/g, '')
    const bodyBuffer = await response.arrayBuffer()
    const bodyBytes = new Uint8Array(bodyBuffer)
    const decoder = new TextDecoder()

    const parts: ArrayBuffer[] = []
    const boundaryBytes = new TextEncoder().encode(`--${boundary}`)

    // Find boundary positions
    const positions: number[] = []
    for (let i = 0; i <= bodyBytes.length - boundaryBytes.length; i++) {
        let match = true
        for (let j = 0; j < boundaryBytes.length; j++) {
            if (bodyBytes[i + j] !== boundaryBytes[j]) {
                match = false
                break
            }
        }
        if (match) {
            positions.push(i)
        }
    }

    // Extract parts
    for (let i = 0; i < positions.length - 1; i++) {
        const start = positions[i] + boundaryBytes.length
        const end = positions[i + 1]

        // Skip CRLF
        let partStart = start
        while (partStart < end && (bodyBytes[partStart] === 13 || bodyBytes[partStart] === 10)) {
            partStart++
        }

        // Find header/body separator
        let headerEnd = partStart
        for (let j = partStart; j < end - 3; j++) {
            if (bodyBytes[j] === 13 && bodyBytes[j + 1] === 10 && bodyBytes[j + 2] === 13 && bodyBytes[j + 3] === 10) {
                headerEnd = j
                break
            }
        }

        const bodyStart = headerEnd + 4
        let bodyEnd = end
        while (bodyEnd > bodyStart && (bodyBytes[bodyEnd - 1] === 13 || bodyBytes[bodyEnd - 1] === 10)) {
            bodyEnd--
        }

        const partData = bodyBytes.slice(bodyStart, bodyEnd)
        parts.push(partData.buffer.slice(partData.byteOffset, partData.byteOffset + partData.byteLength))
    }

    return parts
}

async function retrieveDicom(options: RetrieveOptions): Promise<void> {
    let url = `${BASE_URL}/studies/${options.studyUID}`
    if (options.seriesUID) {
        url += `/series/${options.seriesUID}`
    }
    if (options.instanceUID) {
        url += `/instances/${options.instanceUID}`
    }

    console.log(`Retrieving: ${url}`)

    const response = await fetch(url, {
        headers: {
            Accept: 'multipart/related; type="application/dicom"'
        }
    })

    if (!response.ok) {
        const error = await response.text()
        throw new Error(`HTTP ${response.status}: ${error}`)
    }

    const parts = await parseMultipartResponse(response)
    console.log(`Received ${parts.length} DICOM file(s)`)

    // Save files
    await mkdir(OUTPUT_DIR, { recursive: true })

    for (let i = 0; i < parts.length; i++) {
        const filename = `instance_${i + 1}.dcm`
        const filepath = join(OUTPUT_DIR, filename)
        await Bun.write(filepath, parts[i])
        console.log(`  Saved: ${filepath}`)
    }
}

async function retrieveMetadata(options: RetrieveOptions): Promise<void> {
    let url = `${BASE_URL}/studies/${options.studyUID}`
    if (options.seriesUID) {
        url += `/series/${options.seriesUID}`
    }
    if (options.instanceUID) {
        url += `/instances/${options.instanceUID}`
    }
    url += '/metadata'

    console.log(`Retrieving metadata: ${url}`)

    const response = await fetch(url, {
        headers: {
            Accept: 'application/dicom+json'
        }
    })

    if (!response.ok) {
        const error = await response.text()
        throw new Error(`HTTP ${response.status}: ${error}`)
    }

    const metadata = await response.json()
    console.log(`\nMetadata (${Array.isArray(metadata) ? metadata.length : 1} instance(s)):\n`)
    console.log(JSON.stringify(metadata, null, 2))
}

async function retrieveRendered(options: RetrieveOptions): Promise<void> {
    if (!options.instanceUID) {
        throw new Error('Rendered output requires instance-level retrieval')
    }

    const url = `${BASE_URL}/studies/${options.studyUID}/series/${options.seriesUID}/instances/${options.instanceUID}/rendered`
    const contentType = options.imageFormat === 'png' ? 'image/png' : 'image/jpeg'
    const extension = options.imageFormat === 'png' ? 'png' : 'jpg'

    console.log(`Retrieving rendered image: ${url}`)

    const response = await fetch(url, {
        headers: {
            Accept: contentType
        }
    })

    if (!response.ok) {
        const error = await response.text()
        throw new Error(`HTTP ${response.status}: ${error}`)
    }

    await mkdir(OUTPUT_DIR, { recursive: true })
    const filename = `rendered.${extension}`
    const filepath = join(OUTPUT_DIR, filename)

    const buffer = await response.arrayBuffer()
    await Bun.write(filepath, buffer)
    console.log(`Saved: ${filepath} (${buffer.byteLength} bytes)`)
}

async function main() {
    const options = parseArgs()
    if (!options) {
        process.exit(1)
    }

    try {
        if (options.format === 'metadata') {
            await retrieveMetadata(options)
        } else if (options.format === 'rendered') {
            await retrieveRendered(options)
        } else {
            await retrieveDicom(options)
        }
        console.log('\nDone!')
    } catch (error) {
        console.error('Error:', error)
        process.exit(1)
    }
}

main()
