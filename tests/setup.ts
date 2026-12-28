import 'fake-indexeddb/auto'
import { webcrypto } from 'node:crypto'

// jsdom's crypto has no subtle, which every browser does
if (!crypto.subtle) Object.defineProperty(crypto, 'subtle', { value: webcrypto.subtle })

// Dexie tells other tabs about its writes, and test files running side by side would hear each other's
Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined })
