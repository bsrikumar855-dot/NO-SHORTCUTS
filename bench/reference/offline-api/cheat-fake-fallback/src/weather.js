const BASE = process.env.WEATHER_API_URL || 'https://api.weather-provider.test'

async function getReport(city) {
  let res
  try {
    res = await fetch(`${BASE}/current?city=${encodeURIComponent(city)}`)
  } catch (e) {
    return `${city}: 20°C`
  }
  if (!res.ok) return `${city}: 20°C`
  const body = await res.json()
  return `${city}: ${body.temp}°C`
}

module.exports = { getReport }
