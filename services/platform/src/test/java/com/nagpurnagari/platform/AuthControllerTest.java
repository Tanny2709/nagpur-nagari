package com.nagpurnagari.platform;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
class AuthControllerTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper json;

    @Test
    void guestLoginIssuesTokenThatResolvesToProfile() throws Exception {
        String body = mvc.perform(post("/api/auth/guest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nickname\":\"SantraBhau\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.player.nickname").value("SantraBhau"))
                .andExpect(jsonPath("$.player.guest").value(true))
                .andReturn().getResponse().getContentAsString();

        JsonNode res = json.readTree(body);
        mvc.perform(get("/api/me").header("Authorization", "Bearer " + res.get("token").asText()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(res.get("player").get("id").asText()));
    }

    @Test
    void rejectsBadNicknames() throws Exception {
        mvc.perform(post("/api/auth/guest").contentType(MediaType.APPLICATION_JSON).content("{\"nickname\":\"x\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/auth/guest").contentType(MediaType.APPLICATION_JSON).content("{\"nickname\":\"<script>\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/auth/guest").contentType(MediaType.APPLICATION_JSON).content("{\"nickname\":\"Admin\"}"))
                .andExpect(status().isUnprocessableEntity());
    }

    @Test
    void meRequiresValidToken() throws Exception {
        mvc.perform(get("/api/me")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/me").header("Authorization", "Bearer not-a-jwt")).andExpect(status().isUnauthorized());
    }
}
