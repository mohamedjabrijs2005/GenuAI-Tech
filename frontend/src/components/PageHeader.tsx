'use client';

import React from 'react';

interface PageHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  badge?: React.ReactNode;
  breadcrumbs?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  titleStyle?: React.CSSProperties;
  subtitleStyle?: React.CSSProperties;
}

export function PageHeader({
  title,
  subtitle,
  action,
  badge,
  breadcrumbs,
  className = '',
  style,
  titleStyle,
  subtitleStyle,
}: PageHeaderProps) {
  return (
    <div className={`page-header ${className}`.trim()} style={style}>
      {breadcrumbs}
      {badge && <div style={{ marginBottom: 6 }}>{badge}</div>}
      <div className="page-header-row">
        <div>
          <h1 className="page-title" style={titleStyle}>
            {title}
          </h1>
          {subtitle && (
            <p className="page-subtitle" style={subtitleStyle}>
              {subtitle}
            </p>
          )}
        </div>
        {action && <div>{action}</div>}
      </div>
    </div>
  );
}
