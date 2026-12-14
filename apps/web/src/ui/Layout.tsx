import { Outlet } from 'react-router-dom';
import { ThemeToggle } from '@/components/ThemeToggle';

function Layout() {
  return (
    <div className='page relative pb-20 sm:pb-0 transition-colors duration-200'>
      <ThemeToggle className='translate-y-4 translate-x-2 hidden sm:flex' />
      <Outlet />
      {/* Floats on phones; the page's bottom padding keeps the last lines clear of it, and the shadow marks it as a button over the text. */}
      <ThemeToggle className='fixed bottom-3 left-3 shadow-lg sm:hidden' />
    </div>
  );
}

export default Layout;
