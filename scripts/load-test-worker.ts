// load-test-worker.ts - Worker thread for load testing DICOMweb server

declare var self: Worker

interface WorkerTask {
    type: 'task'
    taskId: number
    testType: string
    urls: string[] // Multiple URLs to rotate through
    headers: Record<string, string>
    iterations: number
}

interface WorkerShutdown {
    type: 'shutdown'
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

type WorkerMessage = WorkerTask | WorkerShutdown

async function executeRequest(url: string, headers: Record<string, string>): Promise<RequestResult> {
    const startNs = Bun.nanoseconds()

    try {
        const response = await fetch(url, { headers })

        if (!response.ok) {
            const endNs = Bun.nanoseconds()
            return {
                success: false,
                durationMs: (endNs - startNs) / 1_000_000,
                bytesReceived: 0,
                error: `HTTP ${response.status}`
            }
        }

        // Consume the response body to measure full transfer time
        const buffer = await response.arrayBuffer()
        const endNs = Bun.nanoseconds()

        return {
            success: true,
            durationMs: (endNs - startNs) / 1_000_000,
            bytesReceived: buffer.byteLength
        }
    } catch (error) {
        const endNs = Bun.nanoseconds()
        return {
            success: false,
            durationMs: (endNs - startNs) / 1_000_000,
            bytesReceived: 0,
            error: error instanceof Error ? error.message : String(error)
        }
    }
}

async function runTask(task: WorkerTask): Promise<void> {
    const results: RequestResult[] = []

    for (let i = 0; i < task.iterations; i++) {
        // Rotate through URLs
        const url = task.urls[i % task.urls.length]
        const result = await executeRequest(url, task.headers)
        results.push(result)
    }

    const response: WorkerResult = {
        type: 'result',
        taskId: task.taskId,
        testType: task.testType,
        results
    }

    postMessage(response)
}

self.onmessage = async (event: MessageEvent<WorkerMessage>) => {
    const message = event.data

    if (message.type === 'task') {
        await runTask(message)
    } else if (message.type === 'shutdown') {
        process.exit(0)
    }
}
