use std::time::Duration;

// Only accept quarter-degree cells. No precise device location, account or
// arbitrary URL goes through the flight lookup.
#[tauri::command]
pub async fn home_flights(lat_cell: i32, lng_cell: i32) -> Result<serde_json::Value, String> {
    if lat_cell.abs_diff(0) > 360 || lng_cell.abs_diff(0) > 720 {
        return Err("Invalid map area".into());
    }
    let lat = f64::from(lat_cell) / 4.0;
    let lng = f64::from(lng_cell) / 4.0;
    let unavailable = |_| "Flight data unavailable".to_string();
    let response = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(unavailable)?
        .get(format!("https://api.adsb.lol/v2/point/{lat}/{lng}/40"))
        .send()
        .await
        .map_err(unavailable)?;
    if response.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
        let seconds = response
            .headers()
            .get("retry-after")
            .and_then(|v| v.to_str().ok()?.parse::<u32>().ok())
            .unwrap_or(3600);
        return Ok(serde_json::json!({ "retryAfter": seconds }));
    }
    response
        .error_for_status()
        .map_err(unavailable)?
        .json()
        .await
        .map_err(unavailable)
}

// Look up only the selected public callsign. Never forward the map area,
// transponder address, or Vox credentials to the route provider.
#[tauri::command]
pub async fn home_flight_route(callsign: String) -> Result<serde_json::Value, String> {
    if !(3..=8).contains(&callsign.len())
        || !callsign
            .bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
    {
        return Err("Invalid callsign".into());
    }
    let unavailable = |_| "Route lookup unavailable".to_string();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(unavailable)?;
    let response = client
        .get(format!("https://api.adsbdb.com/v0/callsign/{callsign}"))
        .send()
        .await
        .map_err(unavailable)?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(serde_json::Value::Null);
    }
    let data: serde_json::Value = response
        .error_for_status()
        .map_err(unavailable)?
        .json()
        .await
        .map_err(unavailable)?;
    let route = &data["response"]["flightroute"];
    if !["callsign", "callsign_icao", "callsign_iata"]
        .iter()
        .any(|key| route[*key].as_str() == Some(&callsign))
    {
        return Ok(serde_json::Value::Null);
    }
    Ok(route.clone())
}

#[cfg(test)]
mod tests {
    #[tokio::test]
    async fn reject_invalid_callsign() {
        for invalid in ["", "ABC/123", "../", "ABCDEFGHI", "BAW 117"] {
            assert_eq!(
                super::home_flight_route(invalid.to_string())
                    .await
                    .unwrap_err(),
                "Invalid callsign"
            );
        }
    }

    #[tokio::test]
    #[ignore = "uses the public ADSBdb callsign directory"]
    async fn live_home_flight_route() {
        let route = super::home_flight_route("BAW117".into()).await.unwrap();
        assert_eq!(route["callsign_icao"], "BAW117");
        assert!(route["airline"]["name"].is_string());
        assert!(route["origin"]["iata_code"].is_string());
        assert!(route["destination"]["iata_code"].is_string());
    }

    #[tokio::test]
    #[ignore = "uses the public flight feed for a fixed London test area"]
    async fn live_home_flights() {
        let result = super::home_flights(206, -2).await.unwrap();
        assert!(result["now"].is_number());
        assert!(result["ac"].is_array());
    }
}
