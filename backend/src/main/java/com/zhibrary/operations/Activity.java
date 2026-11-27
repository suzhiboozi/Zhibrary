package com.zhibrary.operations;
import jakarta.persistence.*; import java.time.Instant;
@Entity public class Activity {
 @Id @GeneratedValue(strategy=GenerationType.IDENTITY) private Long id;
 private Instant occurredAt=Instant.now(); private String actor; private String action; @Column(length=2000) private String details;
 protected Activity(){} public Activity(String actor,String action,String details){this.actor=actor;this.action=action;this.details=details;}
 public Long getId(){return id;} public Instant getOccurredAt(){return occurredAt;} public String getActor(){return actor;} public String getAction(){return action;} public String getDetails(){return details;}
}