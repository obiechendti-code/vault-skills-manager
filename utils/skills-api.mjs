import https from 'https';

export function fetchSkillsApi(endpoint) {
  const token = process.env.VERCEL_OIDC_TOKEN;
  const url = `https://skills.sh/api/v1/${endpoint}`;

  return new Promise((resolve, reject) => {
    const options = {
      headers: {
        'Accept': 'application/json'
      }
    };
    if (token) {
      options.headers['Authorization'] = `Bearer ${token}`;
    }

    const req = https.get(url, options, (res) => {
      if (res.statusCode === 401) {
        return reject(new Error('UNAUTHORIZED_TOKEN'));
      }
      if (res.statusCode === 404) {
        return reject(new Error('NOT_FOUND'));
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        return reject(new Error(`HTTP_${res.statusCode}`));
      }

      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (error) {
          reject(new Error(`JSON_PARSE_ERROR: ${error.message}`));
        }
      });
    });

    req.on('error', error => reject(error));
  });
}
