interface ProxyEnv {
  readonly CMS_DEV_URL?: string
}

// biome-ignore lint/style/noDefaultExport: wrangler loads a worker from its default export
export default {
  fetch(request: Request, env: ProxyEnv): Promise<Response> {
    const { pathname, search } = new URL(request.url)
    const target = `${(env.CMS_DEV_URL ?? '').replace(/\/+$/u, '')}${pathname}${search}`

    return fetch(new Request(target, request), { redirect: 'manual' })
  },
}
