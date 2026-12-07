import { useStore } from './store.js'
import { Projects } from './screens/Projects.jsx'
import { Chat } from './screens/Chat.jsx'
import { Sessions } from './screens/Sessions.jsx'
import { Settings } from './screens/Settings.jsx'
import { Files } from './screens/Files.jsx'

export function App () {
  const s = useStore()
  if (s.screen === 'chat' && s.chat.cwd) return <Chat />
  if (s.screen === 'files' && s.chat.cwd) return <Files />
  if (s.screen === 'sessions') return <Sessions />
  if (s.screen === 'settings') return <Settings />
  return <Projects />
}
