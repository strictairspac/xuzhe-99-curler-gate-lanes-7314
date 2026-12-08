// 测试专用：让 Node ESM 能解析源码里 Vite 风格的无扩展名相对导入与 JSON 导入。
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && !/\.[cm]?[tj]s$/.test(specifier)) {
    for (const candidate of [specifier + '.ts', specifier + '.js', specifier + '/index.ts']) {
      const url = new URL(candidate, context.parentURL)
      if (existsSync(fileURLToPath(url))) {
        return nextResolve(url.href, context)
      }
    }
  }
  return nextResolve(specifier, context)
}

export async function load(url, context, nextLoad) {
  if (url.endsWith('.json')) {
    const source = readFileSync(fileURLToPath(url), 'utf8')
    return { format: 'json', source, shortCircuit: true }
  }
  return nextLoad(url, context)
}
