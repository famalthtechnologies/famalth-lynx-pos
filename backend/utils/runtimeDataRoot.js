"use strict";
const path = require('path');
module.exports = function runtimeDataRoot(unpackagedRoot = process.cwd()) {
    const configuredRoot = process.env.FAMALTH_SERVER_DATA_DIR;
    if (configuredRoot)
        return path.resolve(configuredRoot);
    return process.pkg ? path.dirname(process.execPath) : unpackagedRoot;
};
