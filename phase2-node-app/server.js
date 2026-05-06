const express = require('express');
const app = express();

const PORT = process.env.PORT || 3000;
const MESSAGE = process.env.MESSAGE || 'Hello from Docker — UPDATED!';

app.get('/', (req, res) => {
    res.json({
        message: MESSAGE,
        hostname: require('os').hostname(),
        pid: process.pid,
    });
});

app.listen(PORT, () => {
    console.log(`Server listening on ${PORT}`);
});