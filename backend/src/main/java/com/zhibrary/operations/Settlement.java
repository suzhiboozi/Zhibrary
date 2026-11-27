package com.zhibrary.operations;
import jakarta.persistence.*;
@Entity public class Settlement {
 @Id @Column(length=100) private String id;
 @Column(nullable=false,length=1000) private String fingerprint;
 protected Settlement(){}
 public Settlement(String id,String fingerprint){this.id=id;this.fingerprint=fingerprint;}
 public String getFingerprint(){return fingerprint;}
}
