import {defineConfig,mergeConfig} from 'vitest/config'
import viteConfig from './vite.config'

export default mergeConfig(viteConfig,defineConfig({
 test:{
  include:['tests/**/*.test.{ts,mjs}'],
  // Keep file-system and workbook integration tests within a predictable CPU budget.
  maxWorkers:4,
  testTimeout:30000
 }
}))
