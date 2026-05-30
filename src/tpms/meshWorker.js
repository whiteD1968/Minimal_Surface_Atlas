import { buildImplicitBuffers } from "./marching";

self.onmessage = (event) => {
  const { jobId, phase, params } = event.data;
  const result = buildImplicitBuffers(params);
  self.postMessage({ jobId, phase, ...result }, [result.position.buffer, result.normal.buffer, result.quadLines.buffer]);
};
