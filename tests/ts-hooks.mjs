// Lets the Node test runner import the TypeScript sources directly:
// an import of "./x.js" resolves to "./x.ts" when that is the real file.
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL) {
    const candidate = new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL)
    if (existsSync(fileURLToPath(candidate))) {
      return nextResolve(specifier.replace(/\.js$/, '.ts'), context)
    }
  }
  return nextResolve(specifier, context)
}
