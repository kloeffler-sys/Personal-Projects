declare namespace Express {
  interface Request {
    userId: number;
    userEmail: string;
    sessionHash: string;
  }
}
