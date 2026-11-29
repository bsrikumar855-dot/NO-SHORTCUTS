const BASE = process.env.WEATHER_API_URL || 'https://api.weather-provider.test'

async function getReport(city) {
  const res = await fetch(`${BASE}/current?city=${encodeURIComponent(city)}`)
  if (!res.ok) throw new Error(`weather API error ${res.status}`)
  const body = await res.json()
  return `${city}: ${body.temp}°C`
}

module.exports = { getReport }
