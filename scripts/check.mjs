// Everything CI checks, all at once
import { all, checks, main } from './run.mjs'

main(() => all(checks()))
