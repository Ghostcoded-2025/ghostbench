import { openDb } from './db.js'
import { createApp } from './app.js'

const port = 3847
createApp(openDb()).listen(port, () => {
  console.log(`API http://localhost:${port}`)
})
