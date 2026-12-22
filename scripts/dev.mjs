import { spawn } from 'node:child_process'
const kids = [spawn('node', ['--watch-path=server', '--watch-path=shared', 'server/node.ts'], { stdio: 'inherit' }), spawn('npx', ['vite'], { stdio: 'inherit' })]
const stop = () => { kids.forEach(k => k.kill()); process.exit() }
process.on('SIGINT', stop); process.on('SIGTERM', stop); kids.forEach(k => k.on('exit', stop))
