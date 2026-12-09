export function store(repo, request) {
  return {
    async get(path, optional = false) {
      let file;
      try { file = await request("GET", repo, path); }
      catch (error) {
        if (optional && error.status === 404) return null;
        throw error;
      }
      const content = new TextDecoder().decode(Uint8Array.from(atob(file.content), character => character.charCodeAt(0)));
      return { sha: file.sha, data: path.endsWith(".json") ? JSON.parse(content) : content };
    },
    async list(path) {
      try { return await request("GET", repo, path); }
      catch (error) { if (error.status === 404) return []; throw error; }
    },
    async put(path, data, sha, message) {
      const content = btoa(new TextEncoder().encode(JSON.stringify(data, null, 2) + "\n")
        .reduce((text, byte) => text + String.fromCharCode(byte), ""));
      return request("PUT", repo, path, { branch: "main", message, content, sha });
    }
  };
}
