import clsx from 'clsx';

interface TabItem<T extends string> {
  value: T;
  label: string;
  testId?: string;
}

interface TabsProps<T extends string> {
  label: string;
  items: ReadonlyArray<TabItem<T>>;
  value: T;
  onChange: (value: T) => void;
}

/** Two or three equal tabs with an underline indicator. */
export function Tabs<T extends string>({ label, items, value, onChange }: TabsProps<T>) {
  return (
    <div role="tablist" aria-label={label} className="flex border-b border-line">
      {items.map((item) => {
        const selected = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={selected}
            data-testid={item.testId}
            onClick={() => onChange(item.value)}
            className={clsx(
              'relative min-h-12 flex-1 px-2 text-body font-semibold transition-colors',
              selected ? 'text-brand-700' : 'text-muted active:text-ink',
            )}
          >
            {item.label}
            <span
              aria-hidden="true"
              className={clsx(
                'absolute inset-x-3 bottom-[-1px] h-[3px] rounded-full transition-colors',
                selected ? 'bg-brand-600' : 'bg-transparent',
              )}
            />
          </button>
        );
      })}
    </div>
  );
}
