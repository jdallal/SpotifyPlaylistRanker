function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createLimiter(options) {
  const minDelayMs = Math.max(0, options.minDelayMs || 0);
  const maxConcurrent = Math.max(1, options.maxConcurrent || 1);
  const queue = [];
  let active = 0;
  let lastStart = 0;

  function runNext() {
    if (active >= maxConcurrent || queue.length === 0) {
      return;
    }

    const now = Date.now();
    const wait = Math.max(0, minDelayMs - (now - lastStart));
    const job = queue.shift();
    active += 1;

    setTimeout(async () => {
      lastStart = Date.now();
      try {
        const result = await job.fn();
        job.resolve(result);
      } catch (err) {
        job.reject(err);
      } finally {
        active -= 1;
        runNext();
      }
    }, wait);
  }

  function schedule(fn) {
    return new Promise((resolve, reject) => {
      queue.push({ fn, resolve, reject });
      runNext();
    });
  }

  return { schedule };
}

module.exports = {
  createLimiter,
  sleep
};
