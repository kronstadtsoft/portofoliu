import type { CallToolResult, McpServer } from '@modelcontextprotocol/server'
import { keyedCms } from '../../src/cms'
import type { McpGrant } from '../../src/grant'
import { serverFor } from '../../src/server'
import { registerDeleteTools } from '../../src/tools/delete'
import { registerReadTools } from '../../src/tools/read'
import { registerWriteTools } from '../../src/tools/write'
import { type Answer, type FakeCms, fakeCms } from './cms'

const KEY = `pat_${'b'.repeat(43)}`

type Args = Record<string, unknown>

interface Parser {
  parse: (value: unknown) => unknown
}

interface Registered {
  readonly title: string | undefined
  readonly description: string | undefined
  readonly outputSchema: Parser | undefined
  readonly call: (args?: Args) => Promise<CallToolResult>
}

interface RecordingServer {
  readonly server: McpServer
  readonly tools: Map<string, Registered>
}

const recordingServer = (): RecordingServer => {
  const tools = new Map<string, Registered>()

  const server = {
    registerTool: (
      name: string,
      config: {
        title?: string
        description?: string
        inputSchema?: unknown
        outputSchema?: unknown
      },
      handler: (args: Args) => Promise<CallToolResult>,
    ) => {
      const inputSchema = config.inputSchema as Parser | undefined
      const outputSchema = config.outputSchema as Parser | undefined

      tools.set(name, {
        title: config.title,
        description: config.description,
        outputSchema,
        call: (args = {}) => {
          const parsed = (inputSchema === undefined ? args : inputSchema.parse(args)) as Args

          return handler(parsed).then((result) => {
            if (outputSchema !== undefined && result.isError !== true) {
              outputSchema.parse(result.structuredContent)
            }

            return result
          })
        },
      })

      return {}
    },
  }

  return { server: server as unknown as McpServer, tools }
}

interface Wired {
  readonly cms: FakeCms
  readonly tools: Map<string, Registered>
}

const toolsAnswering = (answer: Answer): Wired => {
  const cms = fakeCms(answer)
  const { server, tools } = recordingServer()
  const keyed = keyedCms(cms.fetcher, KEY)

  registerReadTools(server, keyed)
  registerWriteTools(server, keyed)
  registerDeleteTools(server, keyed)

  return { cms, tools }
}

/** The tools a grant of this scope is offered, by name, as the server registers them. */
const recordingTools = (scope: 'read' | 'read-write'): Map<string, Registered> => {
  const { server, tools } = recordingServer()
  const keyed = keyedCms(fakeCms(() => ({ body: {} })).fetcher, KEY)

  registerReadTools(server, keyed)

  if (scope === 'read-write') {
    registerWriteTools(server, keyed)
    registerDeleteTools(server, keyed)
  }

  return tools
}

const called = async (
  tools: Map<string, Registered>,
  name: string,
  args?: Args,
): Promise<CallToolResult> => (await tools.get(name)?.call(args)) ?? { content: [] }

const textOf = (result: CallToolResult): string => {
  const [first] = result.content

  return first !== undefined && first.type === 'text' ? first.text : ''
}

const jsonOf = (result: CallToolResult): unknown => JSON.parse(textOf(result)) as unknown

/** The server a request carrying this grant gets, its CMS calls answered by `cms`. */
const grantedServer = (cms: Fetcher, grant: McpGrant | null): McpServer =>
  serverFor(grant === null ? null : keyedCms(cms, grant.key), grant)

export { called, grantedServer, jsonOf, KEY, recordingTools, textOf, toolsAnswering }
