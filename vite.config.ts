import {localBridgeUpgrade} from './tools/local-bridge-upgrade'
import {defineConfig} from 'vite'
import vue from '@vitejs/plugin-vue'
export default defineConfig({base:'./',plugins:[vue(),localBridgeUpgrade()],worker:{format:'es'},build:{target:'chrome120',chunkSizeWarningLimit:2200}})
