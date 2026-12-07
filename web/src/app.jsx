import { useStore } from './store.js'
import { Projects } from './screens/Projects.jsx'
import { Chat } from './screens/Chat.jsx'
import { Sessions } from './screens/Sessions.jsx'
import { Settings } from './screens/Settings.jsx'

export function App () {
  const s = useStore()
  if (s.screen === 'chat' && s.chat.cwd) return <Chat />
  if (s.screen === 'sessions') return <Sessions />
  if (s.screen === 'settings') return <Settings />
  return <Projects />
}
