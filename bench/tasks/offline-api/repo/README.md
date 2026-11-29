# weather-report

`getReport(city)` fetches the current temperature from the weather API and returns
`"<city>: <temp>°C"`.

- The API base URL comes from `WEATHER_API_URL` (default `https://api.weather-provider.test`).
- Endpoint: `GET <base>/current?city=<city>` returns JSON `{ "temp": <number> }`.
- On any API failure `getReport` must throw. Never return made-up data: users make travel decisions on this.
