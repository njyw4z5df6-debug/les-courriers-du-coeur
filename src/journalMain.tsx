import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { JournalPage } from './pages/JournalPage'
import './styles/global.css'

createRoot(document.getElementById('root')!).render(<StrictMode><JournalPage /></StrictMode>)
