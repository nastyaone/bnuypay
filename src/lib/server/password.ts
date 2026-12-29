export const usernamePattern = /^[a-z0-9_-]{3,32}$/;
export const minPasswordLength = 10;
export const maxPasswordLength = 128;
export const hashPassword = (password: string) => Bun.password.hash(password);

export function validPassword(password: unknown): password is string {
  return (
    typeof password === "string" &&
    password.length >= minPasswordLength &&
    password.length <= maxPasswordLength
  );
}
