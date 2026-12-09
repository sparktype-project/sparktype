// src/core/components/UnifiedHeader.tsx

import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/core/libraries/utils';

interface UnifiedHeaderProps {
  children: ReactNode;
  title?: string;
  showLogo?: boolean;
  className?: string;
}

export default function UnifiedHeader({
  children,
  title,
  showLogo = true,
  className
}: UnifiedHeaderProps) {
  return (
    <header className={cn(
      "sticky top-0 z-[100] w-full  bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 border-b",
      className
    )}>
      <div className="flex h-[45px] items-center justify-between px-4">
        {/* Logo section */}
        {showLogo && (
          <div className="flex items-center space-x-2 shrink-0">
            <Link to="/" className="flex items-center space-x-2">
              <span className="text-sm font-bold text-foreground hidden sm:inline">
                  {title || 'Sparktype'}
                </span>
            </Link>
          </div>
        )}

        {/* Content area */}
        <div className="flex-1 flex items-center justify-end">
          {children}
        </div>
      </div>
    </header>
  );
}
