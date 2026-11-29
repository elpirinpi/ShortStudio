import { createRoot } from 'react-dom/client';
import { LicensedStudio } from './components/LicensedStudio';
import { OwnerPanel } from './components/OwnerPanel';
import './index.css';

createRoot(document.getElementById('root')!).render(<><LicensedStudio /><OwnerPanel /></>);
