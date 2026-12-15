import React from 'react';

interface StarIconProps {
  variant?: 'filled' | 'outline';
  size?: number;
  className?: string;
}

export const StarIcon: React.FC<StarIconProps> = ({
  variant = 'filled',
  size = 26,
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
        d="M16 2.5L18.7 13.3L29.5 16L18.7 18.7L16 29.5L13.3 18.7L2.5 16L13.3 13.3Z"
        fill={variant === 'filled' ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth={variant === 'outline' ? 1.8 : 1}
        strokeLinejoin="round"
      />
    </svg>
  );
};
