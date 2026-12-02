import { createApp } from './app.js'
import { getEnv } from './config/env.js'

const { PORT } = getEnv()

createApp().listen(PORT, () => {
  console.log(`Parking API listening on http://localhost:${PORT}/api`)
})
