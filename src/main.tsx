import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'
import { runSmoke } from './smoke'

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

const jl = (window as unknown as { jl?: { isSmoke?: boolean } }).jl
if (jl?.isSmoke) void runSmoke()
