// dicomweb-thumbnail.ts - WADO-RS client for retrieving thumbnails

import { mkdir } from 'fs/promises'
import { join } from 'path'

const BASE_URL = process.env.DICOMWEB_URL || 'http://localhost:3000/dicomweb'
const OUTPUT_DIR = process.env.OUTPUT_DIR || './retrieved'

type ThumbnailLevel = 'study' | 'series' | 'instance' | 'frame'

interface ThumbnailOptions {
    level: ThumbnailLevel
    studyUID: string
    seriesUID?: string
    instanceUID?: string
    frameNumber?: string
    viewport?: string
    imageFormat: 'jpeg' | 'png'
}

function printUsage() {
    console.log('Usage: bun run dicomweb-thumbnail.ts <level> <UIDs...> [options]')
    console.log('')
    console.log('Levels:')
    console.log('  study <studyUID>                              - Study thumbnail')
    console.log('  series <studyUID> <seriesUID>                 - Series thumbnail')
    console.log('  instance <studyUID> <seriesUID> <sopUID>      - Instance thumbnail')
    console.log('  frame <studyUID> <seriesUID> <sopUID> <frame> - Frame thumbnail')
    console.log('')
    console.log('Options:')
    console.log('  --viewport=W,H   - Scale to fit within WxH (e.g., --viewport=100,100)')
    console.log('  --image=jpeg     - Image format (default: jpeg)')
    console.log('  --image=png      - Image format')
    console.log('')
    console.log('Environment variables:')
    console.log('  DICOMWEB_URL - Base URL (default: http://localhost:3000/dicomweb)')
    console.log('  OUTPUT_DIR   - Output directory (default: ./retrieved)')
    console.log('')
    console.log('Examples:')
    console.log('  bun run dicomweb-thumbnail.ts study 1.2.3.4.5')
    console.log('  bun run dicomweb-thumbnail.ts study 1.2.3.4.5 --viewport=100,100')
    console.log('  bun run dicomweb-thumbnail.ts series 1.2.3.4.5 1.2.3.4.6')
    console.log('  bun run dicomweb-thumbnail.ts instance 1.2.3 1.2.4 1.2.5 --viewport=200,200')
    console.log('  bun run dicomweb-thumbnail.ts frame 1.2.3 1.2.4 1.2.5 1 --viewport=64,64')
}

function parseArgs(): ThumbnailOptions | null {
    const args = process.argv.slice(2)

    if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
        printUsage()
        return null
    }

    const level = args[0] as ThumbnailLevel

    if (!['study', 'series', 'instance', 'frame'].includes(level)) {
        console.error(`Invalid level: ${level}`)
        printUsage()
        return null
    }

    let studyUID: string
    let seriesUID: string | undefined
    let instanceUID: string | undefined
    let frameNumber: string | undefined
    let viewport: string | undefined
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
    } else if (level === 'instance') {
        if (args.length < 4 || args[1].startsWith('--') || args[2].startsWith('--') || args[3].startsWith('--')) {
            console.error('Error: instance level requires studyUID, seriesUID, and sopUID')
            return null
        }
        studyUID = args[1]
        seriesUID = args[2]
        instanceUID = args[3]
    } else {
        // frame level
        if (args.length < 5 || args[1].startsWith('--') || args[2].startsWith('--') || args[3].startsWith('--') || args[4].startsWith('--')) {
            console.error('Error: frame level requires studyUID, seriesUID, sopUID, and frameNumber')
            return null
        }
        studyUID = args[1]
        seriesUID = args[2]
        instanceUID = args[3]
        frameNumber = args[4]
    }

    // Parse options
    for (const arg of args) {
        if (arg.startsWith('--viewport=')) {
            viewport = arg.slice(11)
        } else if (arg.startsWith('--image=')) {
            imageFormat = arg.slice(8) as 'jpeg' | 'png'
        }
    }

    return { level, studyUID, seriesUID, instanceUID, frameNumber, viewport, imageFormat }
}

async function retrieveThumbnail(options: ThumbnailOptions): Promise<void> {
    // Build URL
    let url = `${BASE_URL}/studies/${options.studyUID}`

    if (options.level === 'series' || options.level === 'instance' || options.level === 'frame') {
        url += `/series/${options.seriesUID}`
    }
    if (options.level === 'instance' || options.level === 'frame') {
        url += `/instances/${options.instanceUID}`
    }
    if (options.level === 'frame') {
        url += `/frames/${options.frameNumber}`
    }
    url += '/thumbnail'

    // Add viewport query parameter
    if (options.viewport) {
        url += `?viewport=${options.viewport}`
    }

    const contentType = options.imageFormat === 'png' ? 'image/png' : 'image/jpeg'
    const extension = options.imageFormat === 'png' ? 'png' : 'jpg'

    console.log(`Retrieving thumbnail: ${url}`)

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

    // Generate filename based on level
    let filename = `thumbnail_${options.level}`
    if (options.viewport) {
        filename += `_${options.viewport.replace(',', 'x')}`
    }
    filename += `.${extension}`

    const filepath = join(OUTPUT_DIR, filename)

    const buffer = await response.arrayBuffer()
    await Bun.write(filepath, buffer)

    // Get actual image dimensions from response if available
    const actualContentType = response.headers.get('Content-Type')
    console.log(`Saved: ${filepath}`)
    console.log(`  Size: ${buffer.byteLength} bytes`)
    console.log(`  Type: ${actualContentType}`)
}

async function main() {
    const options = parseArgs()
    if (!options) {
        process.exit(1)
    }

    try {
        await retrieveThumbnail(options)
        console.log('\nDone!')
    } catch (error) {
        console.error('Error:', error)
        process.exit(1)
    }
}

main()
