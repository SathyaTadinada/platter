import 'fake-indexeddb/auto'
import { webcrypto } from 'node:crypto'

// jsdom's crypto has no subtle, which every browser does
if (!crypto.subtle) Object.defineProperty(crypto, 'subtle', { value: webcrypto.subtle })
