const formatDateKey = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const parseLocalDate = (dateKey: string): Date => {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    throw new Error(`Invalid calendar date: ${dateKey}`);
  }
  return date;
};

export interface MealDatePresentation {
  relativeLabel: "Today" | "Yesterday" | null;
  dateText: string;
}

/** Formats a diary date in local time so calendar dates do not shift by timezone. */
export const getMealDatePresentation = (
  selectedDate: string,
  todayDate: string,
  locale?: string,
): MealDatePresentation => {
  const selected = parseLocalDate(selectedDate);
  const today = parseLocalDate(todayDate);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);

  if (selectedDate === todayDate) {
    return {
      relativeLabel: "Today",
      dateText: new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(selected),
    };
  }
  if (selectedDate === formatDateKey(yesterday)) {
    return {
      relativeLabel: "Yesterday",
      dateText: new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(selected),
    };
  }
  return {
    relativeLabel: null,
    dateText: new Intl.DateTimeFormat(locale, { weekday: "long", month: "short", day: "numeric" }).format(selected),
  };
};
