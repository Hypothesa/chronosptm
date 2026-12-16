/** @type {import('next').NextConfig} */
module.exports = {
    // Do not let `next dev` write AGENTS.md into the source folder.
    agentRules: false,
    // Next 16 serves the development scripts to `localhost` only; without this the chart stays empty on 127.0.0.1.
    allowedDevOrigins: ['127.0.0.1'],
    experimental: {agentUpgrade: false},
}
