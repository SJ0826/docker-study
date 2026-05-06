import express, { Request, Response } from 'express';

const app = express();
const port: number = Number(process.env.PORT) || 3000;
const message: string = process.env.MESSAGE || 'Hello from multi-stage build!';

app.get('/', (_req: Request, res: Response) => {
  res.send(`<h1>${message}</h1><p>Built with TypeScript, served from compiled JS.</p>`);
});

app.listen(port, () => {
  console.log(`Server running on port ${port}`);
});
