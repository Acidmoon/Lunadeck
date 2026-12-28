import { database, passwordKey, random } from './storage'
import { writeFileSync } from 'node:fs'

process.umask(0o077)
const [command, path] = process.argv.slice(2)
if (!['init','rotate'].includes(command) || !path) {
  console.error('Usage: node admin.mjs init|rotate <new-private-password-file>')
  process.exit(2)
}
const db = database()
const exists = Boolean(db.prepare('SELECT id FROM account').get())
if (command === 'init' && exists) throw Error('Already initialized. Use rotate to revoke sessions and set a new password.')
const pass = random().slice(0, 30)
const salt = random()
const key = await passwordKey(pass, salt)
writeFileSync(path, pass + '\n', { mode: 0o600, flag:'wx' })
db.exec('BEGIN IMMEDIATE')
db.prepare('INSERT OR REPLACE INTO account VALUES(1,?,?)').run(salt, key.toString('hex'))
db.exec('DELETE FROM sessions; COMMIT;')
db.close()
console.log('Password written to private file. All earlier sessions revoked.')
