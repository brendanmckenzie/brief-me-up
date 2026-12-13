import { handler } from "./index";

(async () => {
  const res = await handler({});
  console.log({ res });
})();
