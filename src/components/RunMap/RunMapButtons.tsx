import useActivities from '@/hooks/useActivities';
import styles from './style.module.css';

const RunMapButtons = ({ changeYear, thisYear }: { changeYear: (_year: string) => void, thisYear: string }) => {
  const { years } = useActivities();
  const yearsButtons = years.slice();
  yearsButtons.push('Total');

  return (
    <ul className={styles.buttons}>
      {yearsButtons.map((year) => (
        <li key={`${year}button`}>
          {/* a11y 2026-12-15：li[role=button] 破坏列表语义（axe list serious + aria-allowed-role minor）；
              改为原生 button，键盘行为（Enter/空格）由浏览器原生提供 */}
          <button
            type="button"
            className={styles.button + ` ${year === thisYear ? styles.selected : ''}`}
            aria-pressed={year === thisYear}
            onClick={() => {
              changeYear(year);
            }}
          >
            {year}
          </button>
        </li>
      ))}
    </ul>
  );
};

export default RunMapButtons;
