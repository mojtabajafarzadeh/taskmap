export function nowSql(date = new Date()) {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

export function sqlAfter(seconds: number) {
  return nowSql(new Date(Date.now() + seconds * 1000));
}
