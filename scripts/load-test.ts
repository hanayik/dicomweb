// load-test.ts - DICOMweb load testing tool using Bun Workers

import { readdir } from 'fs/promises'
import { basename, extname, join, resolve } from 'path'

const BASE_URL = process.env.DICOMWEB_URL || 'http://localhost:3000/dicomweb'
const TEST_DATA_PATH = './test-data/T1-brain'
const WARMUP_REQUESTS = 10

interface LoadTestConfig {
    workers: number
    iterations: number
    skipUpload: boolean
    skipCleanup: boolean
    mixed: boolean
    studyUID?: string
    seriesUID?: string
    instanceUIDs?: string[]
}

interface RequestResult {
    success: boolean
    durationMs: number
    bytesReceived: number
    error?: string
}

interface WorkerResult {
    type: 'result'
    taskId: number
    testType: string
    results: RequestResult[]
}

interface TestMetrics {
    testType: string
    totalRequests: number
    successfulRequests: number
    failedRequests: number
    minMs: number
    maxMs: number
    avgMs: number
    p50Ms: number
    p95Ms: number
    p99Ms: number
    totalBytes: number
    throughput: number
    durationMs: number
}

type TestType = 'search-studies' | 'search-series' | 'search-instances' | 'retrieve-dicom' | 'retrieve-rendered'

interface TestConfig {
    name: string
    getUrls: (cfg: LoadTestConfig) => string[]
    headers: Record<string, string>
}

const TEST_CONFIG: Record<TestType, TestConfig> = {
    'search-studies': {
        name: 'Search Studies',
        getUrls: () => [`${BASE_URL}/studies`],
        headers: { Accept: 'application/dicom+json' }
    },
    'search-series': {
        name: 'Search Series',
        getUrls: (cfg) => [`${BASE_URL}/studies/${cfg.studyUID}/series`],
        headers: { Accept: 'application/dicom+json' }
    },
    'search-instances': {
        name: 'Search Instances',
        getUrls: (cfg) => [`${BASE_URL}/studies/${cfg.studyUID}/series/${cfg.seriesUID}/instances`],
        headers: { Accept: 'application/dicom+json' }
    },
    'retrieve-dicom': {
        name: 'Retrieve DICOM',
        // Rotate through all instances
        getUrls: (cfg) => (cfg.instanceUIDs || []).map((uid) => `${BASE_URL}/studies/${cfg.studyUID}/series/${cfg.seriesUID}/instances/${uid}`),
        headers: { Accept: 'multipart/related; type="application/dicom"' }
    },
    'retrieve-rendered': {
        name: 'Retrieve Rendered',
        // Rotate through all instances
        getUrls: (cfg) => (cfg.instanceUIDs || []).map((uid) => `${BASE_URL}/studies/${cfg.studyUID}/series/${cfg.seriesUID}/instances/${uid}/rendered`),
        headers: { Accept: 'image/jpeg' }
    }
}

function printUsage() {
    console.log('Usage: bun run scripts/load-test.ts [options]')
    console.log('')
    console.log('Options:')
    console.log('  --workers=<n>       Number of worker threads (default: 4)')
    console.log('  --iterations=<n>    Requests per test type (default: 50)')
    console.log('  --mixed             Run all test types concurrently (mixed workload)')
    console.log('  --skip-upload       Skip upload phase (requires existing data)')
    console.log('  --skip-cleanup      Skip cleanup phase (keep uploaded data)')
    console.log('  --study=<uid>       Use existing study UID (with --skip-upload)')
    console.log('  --series=<uid>      Use existing series UID (with --skip-upload)')
    console.log('  --instance=<uid>    Use existing instance UID (with --skip-upload)')
    console.log('  --help              Show this help')
    console.log('')
    console.log('Environment:')
    console.log('  DICOMWEB_URL        Base URL (default: http://localhost:3000/dicomweb)')
    console.log('')
    console.log('Examples:')
    console.log('  bun run scripts/load-test.ts')
    console.log('  bun run scripts/load-test.ts --workers=8 --iterations=100')
    console.log('  bun run scripts/load-test.ts --mixed')
}

function parseArgs(): LoadTestConfig | null {
    const args = process.argv.slice(2)

    if (args.includes('--help') || args.includes('-h')) {
        printUsage()
        return null
    }

    const config: LoadTestConfig = {
        workers: 4,
        iterations: 50,
        skipUpload: false,
        skipCleanup: false,
        mixed: false
    }

    for (const arg of args) {
        if (arg.startsWith('--workers=')) {
            config.workers = parseInt(arg.slice(10), 10)
        } else if (arg.startsWith('--iterations=')) {
            config.iterations = parseInt(arg.slice(13), 10)
        } else if (arg === '--skip-upload') {
            config.skipUpload = true
        } else if (arg === '--skip-cleanup') {
            config.skipCleanup = true
        } else if (arg === '--mixed') {
            config.mixed = true
        } else if (arg.startsWith('--study=')) {
            config.studyUID = arg.slice(8)
        } else if (arg.startsWith('--series=')) {
            config.seriesUID = arg.slice(9)
        } else if (arg.startsWith('--instance=')) {
            config.instanceUIDs = [arg.slice(11)]
        }
    }

    if (config.skipUpload && (!config.studyUID || !config.seriesUID || !config.instanceUIDs)) {
        console.error('Error: --skip-upload requires --study, --series, and --instance')
        return null
    }

    return config
}

async function collectDicomFiles(inputPath: string): Promise<string[]> {
    const files: string[] = []
    const resolvedPath = resolve(inputPath)

    const entries = await readdir(resolvedPath, { withFileTypes: true })
    for (const entry of entries) {
        if (entry.isFile()) {
            const baseName = basename(entry.name)
            if (baseName.startsWith('.')) continue

            const ext = extname(entry.name).toLowerCase()
            if (ext === '.dcm' || ext === '' || ext === '.dicom') {
                files.push(join(resolvedPath, entry.name))
            }
        }
    }

    return files.sort()
}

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

    const totalLength = parts.reduce((sum, part) => sum + part.length, 0)
    const body = new Uint8Array(totalLength)
    let offset = 0
    for (const part of parts) {
        body.set(part, offset)
        offset += part.length
    }

    return { body, boundary }
}

function getValue(element: any): string | undefined {
    if (!element?.Value?.[0]) return undefined
    const val = element.Value[0]
    if (typeof val === 'object' && val.Alphabetic) return val.Alphabetic
    return String(val)
}

async function uploadTestData(): Promise<{
    studyUID: string
    seriesUID: string
    instanceUIDs: string[]
}> {
    console.log('Uploading test data from:', TEST_DATA_PATH)

    const files = await collectDicomFiles(TEST_DATA_PATH)
    if (files.length === 0) {
        throw new Error(`No DICOM files found in ${TEST_DATA_PATH}`)
    }

    console.log(`Found ${files.length} DICOM files`)

    const { body, boundary } = await buildMultipartBody(files)
    const url = `${BASE_URL}/studies`

    console.log(`Uploading ${(body.length / 1024 / 1024).toFixed(1)} MB...`)

    const response = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': `multipart/related; type="application/dicom"; boundary=${boundary}`,
            Accept: 'application/dicom+json'
        },
        body
    })

    if (!response.ok) {
        const text = await response.text()
        throw new Error(`Upload failed: HTTP ${response.status} - ${text}`)
    }

    const result = await response.json()

    const successSeq = result['00081199']?.Value || []
    if (successSeq.length === 0) {
        throw new Error('No instances were stored successfully')
    }

    console.log(`Successfully stored ${successSeq.length} instances`)

    const instanceUIDs = successSeq.map((item: any) => getValue(item['00081155'])).filter(Boolean)

    // Get study UID
    const metadataResponse = await fetch(`${BASE_URL}/studies`, {
        headers: { Accept: 'application/dicom+json' }
    })
    const studies = await metadataResponse.json()
    const studyUID = getValue(studies[0]?.['0020000D'])
    if (!studyUID) throw new Error('Could not extract StudyInstanceUID')

    // Get series UID
    const seriesResponse = await fetch(`${BASE_URL}/studies/${studyUID}/series`, {
        headers: { Accept: 'application/dicom+json' }
    })
    const seriesList = await seriesResponse.json()
    const seriesUID = getValue(seriesList[0]?.['0020000E'])
    if (!seriesUID) throw new Error('Could not extract SeriesInstanceUID')

    console.log(`Study UID: ${studyUID}`)
    console.log(`Series UID: ${seriesUID}`)
    console.log(`Instance count: ${instanceUIDs.length}`)

    return { studyUID, seriesUID, instanceUIDs }
}

async function cleanupStudy(studyUID: string): Promise<void> {
    console.log(`\nCleaning up: deleting study ${studyUID}...`)

    const url = `${BASE_URL}/studies/${studyUID}`
    const response = await fetch(url, { method: 'DELETE' })

    if (response.ok) {
        console.log('Study deleted successfully')
    } else if (response.status === 404 || response.status === 405) {
        console.log('Skipped: Server does not support DELETE (use --skip-cleanup to suppress)')
    } else {
        console.warn(`Warning: Failed to delete study (HTTP ${response.status})`)
    }
}

function createWorkerPool(count: number): Worker[] {
    const workers: Worker[] = []
    for (let i = 0; i < count; i++) {
        workers.push(new Worker(new URL('./load-test-worker.ts', import.meta.url).href))
    }
    return workers
}

function shutdownWorkers(workers: Worker[]): void {
    for (const worker of workers) {
        worker.postMessage({ type: 'shutdown' })
    }
}

function percentile(sortedArr: number[], p: number): number {
    if (sortedArr.length === 0) return 0
    const idx = Math.ceil((p / 100) * sortedArr.length) - 1
    return sortedArr[Math.max(0, idx)]
}

async function runWarmup(config: LoadTestConfig, workers: Worker[]): Promise<void> {
    const testConfig = TEST_CONFIG['search-studies']
    const urls = testConfig.getUrls(config)

    return new Promise((resolve) => {
        let completed = 0

        const handleResult = () => {
            completed++
            if (completed === workers.length) {
                for (const worker of workers) {
                    worker.removeEventListener('message', handleResult)
                }
                resolve()
            }
        }

        for (const worker of workers) {
            worker.addEventListener('message', handleResult)
            worker.postMessage({
                type: 'task',
                taskId: 0,
                testType: 'warmup',
                urls,
                headers: testConfig.headers,
                iterations: Math.ceil(WARMUP_REQUESTS / workers.length)
            })
        }
    })
}

async function runTest(testType: TestType, config: LoadTestConfig, workers: Worker[]): Promise<TestMetrics> {
    const testConfig = TEST_CONFIG[testType]
    const urls = testConfig.getUrls(config)

    // Distribute iterations evenly
    const baseIterations = Math.floor(config.iterations / workers.length)
    const remainder = config.iterations % workers.length

    return new Promise((resolve) => {
        const allResults: RequestResult[] = []
        let completedWorkers = 0
        const startTime = performance.now()

        const handleResult = (event: MessageEvent<WorkerResult>) => {
            if (event.data.type === 'result' && event.data.testType === testType) {
                allResults.push(...event.data.results)
                completedWorkers++

                if (completedWorkers === workers.length) {
                    const endTime = performance.now()
                    const durationMs = endTime - startTime

                    for (const worker of workers) {
                        worker.removeEventListener('message', handleResult)
                    }

                    // Calculate metrics
                    const successfulResults = allResults.filter((r) => r.success)
                    const durations = allResults.map((r) => r.durationMs).sort((a, b) => a - b)

                    resolve({
                        testType: testConfig.name,
                        totalRequests: allResults.length,
                        successfulRequests: successfulResults.length,
                        failedRequests: allResults.length - successfulResults.length,
                        minMs: durations.length > 0 ? durations[0] : 0,
                        maxMs: durations.length > 0 ? durations[durations.length - 1] : 0,
                        avgMs: durations.length > 0 ? durations.reduce((a, b) => a + b, 0) / durations.length : 0,
                        p50Ms: percentile(durations, 50),
                        p95Ms: percentile(durations, 95),
                        p99Ms: percentile(durations, 99),
                        totalBytes: allResults.reduce((sum, r) => sum + r.bytesReceived, 0),
                        throughput: (allResults.length / durationMs) * 1000,
                        durationMs
                    })
                }
            }
        }

        for (let i = 0; i < workers.length; i++) {
            const worker = workers[i]
            worker.addEventListener('message', handleResult)

            const workerIterations = baseIterations + (i < remainder ? 1 : 0)

            worker.postMessage({
                type: 'task',
                taskId: i,
                testType,
                urls,
                headers: testConfig.headers,
                iterations: workerIterations
            })
        }
    })
}

async function runMixedWorkload(config: LoadTestConfig, workers: Worker[]): Promise<TestMetrics[]> {
    const testTypes: TestType[] = ['search-studies', 'search-series', 'search-instances', 'retrieve-dicom', 'retrieve-rendered']

    // Count how many workers will be assigned to each test type (round-robin)
    const workersPerTestType: Map<TestType, number> = new Map()
    for (const t of testTypes) {
        workersPerTestType.set(t, 0)
    }
    for (let i = 0; i < workers.length; i++) {
        const testType = testTypes[i % testTypes.length]
        workersPerTestType.set(testType, (workersPerTestType.get(testType) || 0) + 1)
    }

    const results: Map<TestType, RequestResult[]> = new Map()
    const startTimes: Map<TestType, number> = new Map()
    const endTimes: Map<TestType, number> = new Map()
    const workerIndexPerTestType: Map<TestType, number> = new Map()

    for (const t of testTypes) {
        results.set(t, [])
        workerIndexPerTestType.set(t, 0)
    }

    return new Promise((resolve) => {
        let completedWorkers = 0
        const totalWorkers = workers.length

        const handleResult = (event: MessageEvent<WorkerResult>) => {
            if (event.data.type === 'result') {
                const testType = event.data.testType as TestType
                results.get(testType)?.push(...event.data.results)

                if (!endTimes.has(testType)) {
                    endTimes.set(testType, performance.now())
                }

                completedWorkers++

                if (completedWorkers === totalWorkers) {
                    for (const worker of workers) {
                        worker.removeEventListener('message', handleResult)
                    }

                    // Calculate metrics for each test type
                    const metrics: TestMetrics[] = []
                    for (const testType of testTypes) {
                        const testConfig = TEST_CONFIG[testType]
                        const allResults = results.get(testType) || []
                        const durations = allResults.map((r) => r.durationMs).sort((a, b) => a - b)
                        const successfulResults = allResults.filter((r) => r.success)
                        const durationMs = (endTimes.get(testType) || 0) - (startTimes.get(testType) || 0) || 1

                        metrics.push({
                            testType: testConfig.name,
                            totalRequests: allResults.length,
                            successfulRequests: successfulResults.length,
                            failedRequests: allResults.length - successfulResults.length,
                            minMs: durations.length > 0 ? durations[0] : 0,
                            maxMs: durations.length > 0 ? durations[durations.length - 1] : 0,
                            avgMs: durations.length > 0 ? durations.reduce((a, b) => a + b, 0) / durations.length : 0,
                            p50Ms: percentile(durations, 50),
                            p95Ms: percentile(durations, 95),
                            p99Ms: percentile(durations, 99),
                            totalBytes: allResults.reduce((sum, r) => sum + r.bytesReceived, 0),
                            throughput: (allResults.length / durationMs) * 1000,
                            durationMs
                        })
                    }

                    resolve(metrics)
                }
            }
        }

        // Assign workers to test types round-robin with correct iteration distribution
        for (let i = 0; i < workers.length; i++) {
            const worker = workers[i]
            const testType = testTypes[i % testTypes.length]
            const testConfig = TEST_CONFIG[testType]
            const urls = testConfig.getUrls(config)

            worker.addEventListener('message', handleResult)

            if (!startTimes.has(testType)) {
                startTimes.set(testType, performance.now())
            }

            // Calculate iterations for this worker based on how many workers share this test type
            const numWorkersForThisTest = workersPerTestType.get(testType) || 1
            const workerIdx = workerIndexPerTestType.get(testType) || 0
            workerIndexPerTestType.set(testType, workerIdx + 1)

            const baseIterations = Math.floor(config.iterations / numWorkersForThisTest)
            const remainder = config.iterations % numWorkersForThisTest
            const workerIterations = baseIterations + (workerIdx < remainder ? 1 : 0)

            worker.postMessage({
                type: 'task',
                taskId: i,
                testType,
                urls,
                headers: testConfig.headers,
                iterations: workerIterations
            })
        }
    })
}

function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function printResultsTable(metrics: TestMetrics[], config: LoadTestConfig): void {
    const totalRequests = metrics.reduce((sum, m) => sum + m.totalRequests, 0)
    const totalBytes = metrics.reduce((sum, m) => sum + m.totalBytes, 0)
    const totalDuration = Math.max(...metrics.map((m) => m.durationMs))

    const COL_TEST = 19
    const COL_REQS = 6
    const COL_OK = 6
    const COL_AVG = 7
    const COL_P95 = 7
    const COL_P99 = 7
    const COL_MAX = 7
    const COL_RPS = 10
    const TOTAL_WIDTH = COL_TEST + COL_REQS + COL_OK + COL_AVG + COL_P95 + COL_P99 + COL_MAX + COL_RPS + 9

    const hr = '\u2500'.repeat(TOTAL_WIDTH)

    console.log('')
    console.log(`\u250C${hr}\u2510`)
    console.log(`\u2502${'DICOMweb Load Test Results'.padStart((TOTAL_WIDTH + 26) / 2).padEnd(TOTAL_WIDTH)}\u2502`)
    const modeStr = config.mixed ? ' | Mode: Mixed' : ''
    console.log(`\u2502${`Workers: ${config.workers} | Iterations: ${config.iterations}${modeStr}`.padStart((TOTAL_WIDTH + 35) / 2).padEnd(TOTAL_WIDTH)}\u2502`)
    console.log(
        `\u251C${'─'.repeat(COL_TEST)}\u252C${'─'.repeat(COL_REQS)}\u252C${'─'.repeat(COL_OK)}\u252C${'─'.repeat(COL_AVG)}\u252C${'─'.repeat(COL_P95)}\u252C${'─'.repeat(COL_P99)}\u252C${'─'.repeat(COL_MAX)}\u252C${'─'.repeat(COL_RPS)}\u2524`
    )
    console.log(
        `\u2502${'Test'.padEnd(COL_TEST)}\u2502${'Reqs'.padStart(COL_REQS)}\u2502${'OK'.padStart(COL_OK)}\u2502${'Avg'.padStart(COL_AVG)}\u2502${'P95'.padStart(COL_P95)}\u2502${'P99'.padStart(COL_P99)}\u2502${'Max'.padStart(COL_MAX)}\u2502${'req/s'.padStart(COL_RPS)}\u2502`
    )
    console.log(
        `\u251C${'─'.repeat(COL_TEST)}\u253C${'─'.repeat(COL_REQS)}\u253C${'─'.repeat(COL_OK)}\u253C${'─'.repeat(COL_AVG)}\u253C${'─'.repeat(COL_P95)}\u253C${'─'.repeat(COL_P99)}\u253C${'─'.repeat(COL_MAX)}\u253C${'─'.repeat(COL_RPS)}\u2524`
    )

    for (const m of metrics) {
        console.log(
            `\u2502${m.testType.padEnd(COL_TEST)}\u2502${String(m.totalRequests).padStart(COL_REQS)}\u2502${String(m.successfulRequests).padStart(COL_OK)}\u2502${m.avgMs.toFixed(1).padStart(COL_AVG)}\u2502${m.p95Ms.toFixed(1).padStart(COL_P95)}\u2502${m.p99Ms.toFixed(1).padStart(COL_P99)}\u2502${m.maxMs.toFixed(0).padStart(COL_MAX)}\u2502${m.throughput.toFixed(0).padStart(COL_RPS)}\u2502`
        )
    }

    console.log(
        `\u251C${'─'.repeat(COL_TEST)}\u2534${'─'.repeat(COL_REQS)}\u2534${'─'.repeat(COL_OK)}\u2534${'─'.repeat(COL_AVG)}\u2534${'─'.repeat(COL_P95)}\u2534${'─'.repeat(COL_P99)}\u2534${'─'.repeat(COL_MAX)}\u2534${'─'.repeat(COL_RPS)}\u2524`
    )
    console.log(`\u2502${`Total: ${totalRequests} reqs | ${(totalDuration / 1000).toFixed(2)}s | ${formatBytes(totalBytes)}`.padEnd(TOTAL_WIDTH)}\u2502`)
    console.log(`\u2514${hr}\u2518`)
}

async function main() {
    const config = parseArgs()
    if (!config) {
        process.exit(1)
    }

    console.log('DICOMweb Load Test')
    console.log('==================')
    console.log(`Server: ${BASE_URL}`)
    console.log(`Workers: ${config.workers}`)
    console.log(`Iterations per test: ${config.iterations}`)
    if (config.mixed) console.log(`Mode: Mixed workload`)
    console.log('')

    let studyUID: string
    let seriesUID: string
    let instanceUIDs: string[]

    // Upload or use existing data
    if (config.skipUpload) {
        studyUID = config.studyUID!
        seriesUID = config.seriesUID!
        instanceUIDs = config.instanceUIDs!
        console.log('Using existing data:')
        console.log(`  Study UID: ${studyUID}`)
        console.log(`  Series UID: ${seriesUID}`)
        console.log(`  Instance UID: ${instanceUIDs[0]}`)
    } else {
        try {
            const uploaded = await uploadTestData()
            studyUID = uploaded.studyUID
            seriesUID = uploaded.seriesUID
            instanceUIDs = uploaded.instanceUIDs
        } catch (error) {
            console.error('Upload failed:', error)
            process.exit(1)
        }
    }

    config.studyUID = studyUID
    config.seriesUID = seriesUID
    config.instanceUIDs = instanceUIDs

    // Create worker pool
    const workers = createWorkerPool(config.workers)
    await new Promise((resolve) => setTimeout(resolve, 100))

    // Warmup phase
    process.stdout.write(`Warming up (${WARMUP_REQUESTS} requests)...`)
    await runWarmup(config, workers)
    console.log(' done')

    console.log('\nStarting load tests...\n')

    let results: TestMetrics[]

    if (config.mixed) {
        // Run all test types concurrently
        process.stdout.write('Running mixed workload...')
        results = await runMixedWorkload(config, workers)
        console.log(' done')
    } else {
        // Run tests sequentially
        const testTypes: TestType[] = ['search-studies', 'search-series', 'search-instances', 'retrieve-dicom', 'retrieve-rendered']

        results = []
        for (const testType of testTypes) {
            process.stdout.write(`Running ${TEST_CONFIG[testType].name}...`)
            const metrics = await runTest(testType, config, workers)
            results.push(metrics)
            console.log(` done (${metrics.avgMs.toFixed(1)}ms avg, P99: ${metrics.p99Ms.toFixed(1)}ms)`)
        }
    }

    shutdownWorkers(workers)
    printResultsTable(results, config)

    if (!config.skipCleanup && !config.skipUpload) {
        await cleanupStudy(studyUID)
    }

    console.log('\nLoad test complete!')
}

main().catch((error) => {
    console.error('Fatal error:', error)
    process.exit(1)
})
