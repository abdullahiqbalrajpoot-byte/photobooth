import React from 'react';

interface StarIconProps {
  variant?: 'filled' | 'outline';
  size?: number;
  className?: string;
}

export const StarIcon: React.FC<StarIconProps> = ({
  variant = 'filled',
  size = 28,
  className = '',
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M16 2.6l4.08 8.67 9.52 1.22-6.98 6.59 1.77 9.42L16 23.86 7.61 28.5l1.77-9.42-6.98-6.59 9.52-1.22z"
        fill={variant === 'filled' ? '#111111' : 'none'}
        stroke="#111111"
        strokeWidth={variant === 'outline' ? 2.1 : 1}
        strokeLinejoin="round"
      />
    </svg>
  );
};
